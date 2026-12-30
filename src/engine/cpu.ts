import { getCardById, isCharacterCard } from '@/src/data/cardCatalog';
import {
  MAX_BOARD_SLOTS,
  MAX_SET_SLOTS,
  areAbilitiesNegated,
  canActivateCharacterAbility,
  canCharacterAttackTwice,
  checkCardPlayCondition,
  getActionCardCost,
  getActiveEffects,
  getCombatDamageValue,
  getEffectiveGenerations,
  getEffectivePower,
  getOpponentId,
  getRemainingDefense,
  isCharacterUnblockable,
  isCharacterUntargetableByOpponent,
} from '@/src/engine/effects';
import { getEffectiveRules, getHandDiscardTarget } from '@/src/engine/customRules';
import { isReactionActivatable } from '@/src/engine/reducer';
import { BoardCharacter, CardId, GameAction, GameState, PlayerId, ResponseWindow } from '@/src/engine/types';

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
  const blinkBonus = char.blinkDirectDamageActive ? dmg * 0.8 : 0;
  const activeEffs = getActiveEffects(state, char);
  const abilityBonus =
    activeEffs.some(
      (e) =>
        e.id === '044_dismantle' ||
        e.id === '041_technique_extinguishment' ||
        e.id === '023_confinement' ||
        e.id === '077_spear_of_justice' ||
        e.id === '086_teleport' ||
        e.id === '066_master_of_mystics'
    )
      ? 1.5
      : 0;
  return (
    getEffectivePower(state, char) * 2.2 +
    getRemainingDefense(state, char) +
    getEffectiveGenerations(state, char) * 1.4 +
    (card?.type === 'Character Form' ? 2 : 0) +
    unblockableBonus +
    doubleAttackBonus +
    blinkBonus +
    abilityBonus
  );
}

function getProjectedEnergyGain(state: GameState, playerId: PlayerId): number {
  let gain = 1;
  for (const ch of state.players[playerId].board) {
    gain += getEffectiveGenerations(state, ch);
  }
  return gain;
}

function getReadyDefenders(
  state: GameState,
  playerId: PlayerId,
  excludeInstanceIds?: Set<string>
): BoardCharacter[] {
  return state.players[playerId].board.filter((b) => {
    if (excludeInstanceIds?.has(b.instanceId)) return false;
    return (!b.tapped && !b.exhausted) || Boolean(b.canBlockTappedOrExhaustedThisTurn);
  });
}

/**
 * Exact minimum Core damage taken when the opponent attacks with `incomingHits`
 * (largest-first, worst-case ordering against free multi-blocking) and the defender
 * assigns living blockers optimally. Excess damage on a blocker's lethal hit never
 * spills to Core Health, only subsequent hits after it dies.
 */
function simulateMinUnblockedDamage(incomingHits: number[], blockerRemDefs: number[]): number {
  const hits = incomingHits.filter((d) => d > 0).sort((a, b) => b - a);
  if (hits.length === 0) return 0;
  const startDefs = blockerRemDefs.filter((d) => d > 0).sort((a, b) => b - a);
  if (startDefs.length === 0) {
    return hits.reduce((sum, d) => sum + d, 0);
  }

  const memo = new Map<string, number>();

  const solve = (hitIdx: number, defs: number[]): number => {
    if (hitIdx >= hits.length) return 0;
    const hit = hits[hitIdx];
    if (defs.length === 0) {
      let rem = 0;
      for (let i = hitIdx; i < hits.length; i++) rem += hits[i];
      return rem;
    }

    const key = `${hitIdx}|${defs.join(',')}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;

    // Option A: leave this hit unblocked (only useful if saving a blocker prevents a bigger total —
    // rarely needed since hits are sorted descending, but kept as a safe upper baseline).
    let best = hit + solve(hitIdx + 1, defs);

    // Option B: assign each distinct defense value once to absorb this hit
    let prevDef = -1;
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      if (d === prevDef) continue;
      prevDef = d;
      const nextDefs = defs.slice(0, i).concat(defs.slice(i + 1));
      if (d > hit) {
        nextDefs.push(d - hit);
        nextDefs.sort((a, b) => b - a);
      }
      const candidate = solve(hitIdx + 1, nextDefs);
      if (candidate < best) best = candidate;
      if (best === 0) break;
    }

    memo.set(key, best);
    return best;
  };

  return solve(0, startDefs);
}

interface CrackbackEstimate {
  unblockableDmg: number;
  blockableDmg: number;
  totalDmg: number;
  minUnblockedDmg: number;
}

/**
 * Estimates opponent's crackback damage on their upcoming turn (after they untap
 * their entire board) against the CPU's currently reserved `keptDefenders`.
 */
function estimateOpponentCrackback(
  state: GameState,
  cpuPlayerId: PlayerId,
  keptDefenders: BoardCharacter[]
): CrackbackEstimate {
  const opp = state.players[getOpponentId(cpuPlayerId)];
  let unblockableDmg = 0;
  const blockableHits: number[] = [];

  for (const ch of opp.board) {
    const dmg = getCombatDamageValue(state, ch);
    if (dmg <= 0) continue;
    const hitCount = canCharacterAttackTwice(state, ch) ? 2 : 1;
    if (isCharacterUnblockable(state, ch)) {
      unblockableDmg += dmg * hitCount;
    } else {
      for (let i = 0; i < hitCount; i++) {
        blockableHits.push(dmg);
      }
    }
  }

  const blockableDmg = blockableHits.reduce((sum, d) => sum + d, 0);
  const blockerDefs = keptDefenders.map((d) => getRemainingDefense(state, d));
  const blockableThrough = simulateMinUnblockedDamage(blockableHits, blockerDefs);

  return {
    unblockableDmg,
    blockableDmg,
    totalDmg: unblockableDmg + blockableDmg,
    minUnblockedDmg: unblockableDmg + blockableThrough,
  };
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

function scoreReactionSetPriority(cardId: CardId): number {
  if (cardId === '073' || cardId === '020') return 95;
  if (cardId === '007') return 88;
  if (cardId === '006') return 84;
  if (cardId === '072') return 80;
  if (cardId === '061') return 74;
  if (cardId === '012') return 68;
  return 50;
}

function scoreHandKeepValue(
  state: GameState,
  cpuPlayerId: PlayerId,
  cid: CardId,
  difficulty: CpuDifficulty
): number {
  const cpu = state.players[cpuPlayerId];
  const opp = state.players[getOpponentId(cpuPlayerId)];
  const c = getCardById(cid);
  if (!c) return 0;
  if (difficulty === 'easy') return -(c.cost ?? 0);

  if (difficulty === 'hard') {
    const underPressure = cpu.board.length < opp.board.length || cpu.coreHealth <= 10;
    if (c.type === 'Character Form') {
      const hasBase =
        cpu.board.some((b) => getCardById(b.cardId)?.name === c.formOf) ||
        cpu.hand.some((h) => getCardById(h)?.name === c.formOf);
      const copyCount = cpu.hand.filter((h) => h === cid).length;
      if (!hasBase) return 5;
      return copyCount > 1 ? 58 : 78;
    }
    if (c.id === '001' || c.id === '004') {
      const hasAnyForm =
        cpu.hand.some((h) => getCardById(h)?.type === 'Character Form') ||
        cpu.discardPile.some((d) => getCardById(d)?.type === 'Character Form');
      return hasAnyForm ? 96 : 62;
    }
    if (c.type === 'Action Card') return scoreActionCardValue(cid);
    if (c.type === 'Reaction Card') return underPressure ? 72 : 60;
    // Core Character: keep curve pieces, energy generators, and sturdy blockers when pressured
    const affordableSoon = (c.cost ?? 0) <= cpu.coreEnergy + 3;
    const genBonus = state.turnNumber <= 4 ? (c.generates ?? 0) * 6 : (c.generates ?? 0) * 2;
    const defBonus = underPressure ? (c.defense ?? 0) * 2.5 : 0;
    return (affordableSoon ? 62 : 28) + genBonus + defBonus;
  }

  return (
    (c.type === 'Character Form' ? 1 : 3) +
    ((c.cost ?? 0) <= cpu.coreEnergy ? 2 : 0) +
    (c.type === 'Reaction Card' ? 1 : 0)
  );
}

function shouldCounterStackItem(
  state: GameState,
  cpuPlayerId: PlayerId,
  difficulty: CpuDifficulty,
  rw: ResponseWindow,
  reactionCardId: '020' | '073'
): boolean {
  if (difficulty === 'easy') return true;
  const top = rw.stack[rw.stack.length - 1] ?? rw.openedByAction;
  if (!top || top.countered) return false;
  // Never counter our own plays
  if (top.sourcePlayerId === cpuPlayerId) return false;
  // Jacob's Ladder (047) cannot be countered — don't waste a counter on it
  if (top.kind === 'PLAY_ACTION' && top.cardId === '047') return false;

  const cpu = state.players[cpuPlayerId];
  const opp = state.players[getOpponentId(cpuPlayerId)];

  if (top.kind === 'PLAY_ACTION' && top.cardId) {
    const highImpact = new Set([
      '001', '004', '045', '070', '087', // Formify effects
      '026', '078', '080', '046', '028', '037', // Hard removal / board wipes
      '002', '005', '009', // Resurrect / big draw
      '021', '010', '008', '013', // Big swings / unblockable / Blink
    ]);
    if (highImpact.has(top.cardId)) return true;
    // On Medium, also counter tutors like Dust Shopping / Assemble / Law of Nature
    if (difficulty === 'medium' && (top.cardId === '038' || top.cardId === '071' || top.cardId === '011')) {
      return true;
    }
    return cpu.coreHealth <= 6 && cpu.coreEnergy >= 5;
  }

  if (top.kind === 'PLAY_CHARACTER' && top.cardId) {
    const c = getCardById(top.cardId);
    if (!c) return false;
    if (difficulty === 'hard') {
      return (c.cost ?? 0) >= 3 || (c.power ?? 0) >= 3 || (c.generates ?? 0) >= 2 || cpu.coreHealth <= 6;
    }
    return (c.cost ?? 0) >= 2 || (c.generates ?? 0) >= 2;
  }

  if (top.kind === 'DECLARE_ATTACK' && reactionCardId === '020') {
    if (state.pendingAttack.length === 0) return false;
    let unblockableDmg = 0;
    const blockableHits: number[] = [];
    for (const a of state.pendingAttack) {
      const atk = opp.board.find((c) => c.instanceId === a.attackerInstanceId);
      if (!atk) continue;
      const dmg = getCombatDamageValue(state, atk);
      if (dmg <= 0) continue;
      if (isCharacterUnblockable(state, atk)) {
        unblockableDmg += dmg;
      } else {
        if (atk.blinkDirectDamageActive) unblockableDmg += getEffectivePower(state, atk);
        blockableHits.push(dmg);
      }
    }
    const readyDefDefs = getReadyDefenders(state, cpuPlayerId).map((d) =>
      getRemainingDefense(state, d)
    );
    const totalIncoming =
      unblockableDmg + blockableHits.reduce((sum, d) => sum + d, 0);
    const unblockedAfterDefense =
      unblockableDmg + simulateMinUnblockedDamage(blockableHits, readyDefDefs);
    if (unblockedAfterDefense >= cpu.coreHealth) return true;
    if (totalIncoming >= cpu.coreHealth && state.pendingAttack.length >= 2) return true;
    if (unblockableDmg >= 3) return true;
    return unblockedAfterDefense >= (difficulty === 'hard' ? 4 : 3);
  }

  if (top.kind === 'ACTIVATE_ABILITY' && top.abilityId) {
    const highImpactAbilities = new Set([
      '044_dismantle',
      '056_cut_down',
      '083_judgement_cut',
      '086_teleport',
      '041_technique_extinguishment',
      '023_confinement',
      '077_spear_of_justice',
      '067_survival_of_the_fittest',
      '082_devil_bringer',
    ]);
    return highImpactAbilities.has(top.abilityId);
  }

  return true;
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

  const nonTrappedReady = readyAttackers.filter((a) => !a.trappedByFalseMercy);
  if (alreadyCommitted.length === 0 && nonTrappedReady.length === 0) return false;

  let guaranteedDirectDmg = 0;
  const blockableDamages: number[] = [];

  for (const atk of alreadyCommitted) {
    const dmg = getCombatDamageValue(state, atk);
    if (dmg <= 0) continue;
    if (isCharacterUnblockable(state, atk)) {
      guaranteedDirectDmg += dmg;
    } else {
      if (atk.blinkDirectDamageActive) guaranteedDirectDmg += getEffectivePower(state, atk);
      blockableDamages.push(dmg);
    }
  }

  for (const atk of nonTrappedReady) {
    const dmg = getCombatDamageValue(state, atk);
    if (dmg <= 0) continue;
    const maxAtk = canCharacterAttackTwice(state, atk) ? 2 : 1;
    const swingsLeft = Math.max(0, maxAtk - atk.attacksMadeThisTurn);
    if (swingsLeft <= 0) continue;
    if (isCharacterUnblockable(state, atk)) {
      guaranteedDirectDmg += dmg * swingsLeft;
    } else {
      if (atk.blinkDirectDamageActive) {
        guaranteedDirectDmg += getEffectivePower(state, atk) * swingsLeft;
      }
      for (let i = 0; i < swingsLeft; i++) {
        blockableDamages.push(dmg);
      }
    }
  }

  const unblockedSum =
    oppReadyBlockers.length === 0
      ? blockableDamages.reduce((sum, d) => sum + d, 0)
      : simulateMinUnblockedDamage(
          blockableDamages,
          oppReadyBlockers.map((b) => getRemainingDefense(state, b))
        );

  // Also keep conservative direct-damage lethal safe when opponent has blockers with huge defense
  return guaranteedDirectDmg + unblockedSum >= opp.coreHealth;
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
        const sorted = [...candidates].sort(
          (a, b) =>
            scoreHandKeepValue(state, cpuPlayerId, a, 'hard') -
            scoreHandKeepValue(state, cpuPlayerId, b, 'hard')
        );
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
        // Balance Core Energy gained against losing board threat / Form / energy generator
        const sorted = [...candidates].sort((a, b) => {
          const ca = cpu.board.find((c) => c.instanceId === a);
          const cb = cpu.board.find((c) => c.instanceId === b);
          const scoreSac = (ch?: BoardCharacter) => {
            if (!ch) return -999;
            const cost = getCardById(ch.cardId)?.cost ?? 0;
            return cost * 3 - scoreThreat(state, ch) - getEffectiveGenerations(state, ch) * 2;
          };
          return scoreSac(cb) - scoreSac(ca);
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
          target &&
            (dmg >= getRemainingDefense(state, target) ||
              (dmg >= 3 && getRemainingDefense(state, target) <= dmg + 2))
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
      if (inter.preventionKind === 'TOMMY') {
        const tommy = cpu.board.find((c) => c.instanceId === inter.sourceInstanceId);
        if (!tommy) {
          return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: false };
        }
        const isForm = target.baseCoreCardId !== undefined;
        if (difficulty === 'easy') {
          return {
            type: 'RESOLVE_INTERACTION',
            playerId: cpuPlayerId,
            accept: isForm || (targetCard.cost ?? 0) >= 3,
          };
        }
        const savesHigherThreat = scoreThreat(state, target) > scoreThreat(state, tommy);
        const savesHigherGen =
          getEffectiveGenerations(state, target) > getEffectiveGenerations(state, tommy);
        const needsHeal = cpu.coreHealth <= 8;
        return {
          type: 'RESOLVE_INTERACTION',
          playerId: cpuPlayerId,
          accept: isForm || savesHigherThreat || savesHigherGen || needsHeal,
        };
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
      if (shouldCounterStackItem(state, cpuPlayerId, difficulty, rw, sc.cardId)) {
        return { type: 'ACTIVATE_REACTION', playerId: cpuPlayerId, instanceId: sc.instanceId };
      }
      continue;
    }
    if (sc.cardId === '012' && difficulty !== 'easy' && state.pendingAttack.length > 0) {
      const unblockedIncoming = state.pendingAttack
        .filter((a) => a.blockerInstanceIds.length === 0)
        .reduce((sum, a) => {
          const atk = opp.board.find((c) => c.instanceId === a.attackerInstanceId);
          return sum + (atk && !isCharacterUnblockable(state, atk) ? getCombatDamageValue(state, atk) : 0);
        }, 0);
      const tappedTough = cpu.board
        .filter(
          (c) =>
            (c.tapped || c.exhausted) &&
            !c.canBlockTappedOrExhaustedThisTurn &&
            getCardById(c.cardId)?.class === 'Tough'
        )
        .sort((a, b) => getRemainingDefense(state, b) - getRemainingDefense(state, a))[0];
      if (tappedTough && (unblockedIncoming >= cpu.coreHealth || unblockedIncoming >= 3)) {
        return {
          type: 'ACTIVATE_REACTION',
          playerId: cpuPlayerId,
          instanceId: sc.instanceId,
          targetIds: [tappedTough.instanceId],
        };
      }
    }
    if (sc.cardId === '006' || sc.cardId === '061') {
      const attackers = state.pendingAttack
        .map((a) => ({
          entry: a,
          char: opp.board.find((c) => c.instanceId === a.attackerInstanceId),
        }))
        .filter(
          (x): x is { entry: (typeof state.pendingAttack)[number]; char: BoardCharacter } =>
            Boolean(x.char) && !isCharacterUntargetableByOpponent(state, x.char!, cpuPlayerId)
        )
        .filter((x) => {
          if (sc.cardId === '061' && difficulty !== 'easy') {
            return getActiveEffects(state, x.char).length > 0;
          }
          return true;
        })
        .sort((a, b) => {
          // For Fang of Leviathan (006), prioritize unblocked/unblockable/double-attackers
          if (sc.cardId === '006' && difficulty !== 'easy') {
            const unblockedA = a.entry.blockerInstanceIds.length === 0 ? 1 : 0;
            const unblockedB = b.entry.blockerInstanceIds.length === 0 ? 1 : 0;
            if (unblockedA !== unblockedB) return unblockedB - unblockedA;
            const scoreA =
              getCombatDamageValue(state, a.char) * (canCharacterAttackTwice(state, a.char) ? 1.8 : 1) +
              (isCharacterUnblockable(state, a.char) ? 2 : 0);
            const scoreB =
              getCombatDamageValue(state, b.char) * (canCharacterAttackTwice(state, b.char) ? 1.8 : 1) +
              (isCharacterUnblockable(state, b.char) ? 2 : 0);
            return scoreB - scoreA;
          }
          return getCombatDamageValue(state, b.char) - getCombatDamageValue(state, a.char);
        });

      const minPowerThreshold = difficulty === 'easy' ? 4 : difficulty === 'hard' ? 1 : 2;
      if (
        attackers[0] &&
        (getCombatDamageValue(state, attackers[0].char) >= minPowerThreshold ||
          getCombatDamageValue(state, attackers[0].char) >= cpu.coreHealth ||
          (sc.cardId === '061' && getActiveEffects(state, attackers[0].char).length > 0))
      ) {
        return {
          type: 'ACTIVATE_REACTION',
          playerId: cpuPlayerId,
          instanceId: sc.instanceId,
          targetIds: [attackers[0].char.instanceId],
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
        if (atkPow > 0 && (!bestPair || atkPow > bestPair.atkPow)) {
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
      const otherUnblockedDmg = state.pendingAttack
        .filter(
          (a) =>
            a.attackerInstanceId !== attackers[0].instanceId &&
            a.blockerInstanceIds.length === 0
        )
        .reduce((sum, a) => {
          const c = opp.board.find((x) => x.instanceId === a.attackerInstanceId);
          return sum + (c ? getCombatDamageValue(state, c) : 0);
        }, 0);
      const lNeededToBlock =
        difficulty === 'hard' &&
        lChar &&
        otherUnblockedDmg >= cpu.coreHealth &&
        getReadyDefenders(state, cpuPlayerId, new Set([lChar.instanceId])).length === 0;
      if (
        lChar &&
        !lNeededToBlock &&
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
  const opp = state.players[getOpponentId(cpuPlayerId)];
  if (cpu.board.length >= MAX_BOARD_SLOTS) return null;

  // Easy avoids swarming the 4th slot unless it has abundant Core Energy
  if (difficulty === 'easy' && cpu.board.length >= 3 && cpu.coreEnergy < 5) {
    return null;
  }

  const readyDefs = getReadyDefenders(state, cpuPlayerId);
  const crackback = estimateOpponentCrackback(state, cpuPlayerId, readyDefs);
  const needsBlocker =
    difficulty === 'hard' &&
    opp.board.length > 0 &&
    (crackback.minUnblockedDmg >= cpu.coreHealth - 3 || cpu.coreHealth <= 8);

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
        const defWeight = needsBlocker ? 2.6 : 1.1;
        const formSynergy = (c: typeof a) =>
          cpu.hand.some((h) => getCardById(h)?.formOf === c.name) ? 4.5 : 0;
        const sa =
          (a.generates ?? 0) * rampWeight +
          (a.power ?? 0) * 1.8 +
          (a.defense ?? 0) * defWeight +
          formSynergy(a);
        const sb =
          (b.generates ?? 0) * rampWeight +
          (b.power ?? 0) * 1.8 +
          (b.defense ?? 0) * defWeight +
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

function canCombatOccurThisTurn(state: GameState): boolean {
  return state.turnNumber > 1 || getEffectiveRules(state).allowTurnOneCombat;
}

function isSafeToCommitAttacker(
  state: GameState,
  cpuPlayerId: PlayerId,
  difficulty: CpuDifficulty,
  candidate: BoardCharacter,
  opts?: { atkDmg?: number; atkDef?: number; unblockable?: boolean }
): boolean {
  const cpu = state.players[cpuPlayerId];
  const opp = state.players[getOpponentId(cpuPlayerId)];
  if (opp.board.length === 0) return true;
  const readyDefs = getReadyDefenders(state, cpuPlayerId);
  const crackbackBefore = estimateOpponentCrackback(state, cpuPlayerId, readyDefs);
  if (crackbackBefore.minUnblockedDmg >= cpu.coreHealth) return true;
  const remainingDefs = readyDefs.filter((d) => d.instanceId !== candidate.instanceId);
  const crackbackAfter = estimateOpponentCrackback(state, cpuPlayerId, remainingDefs);
  const delta = crackbackAfter.minUnblockedDmg - crackbackBefore.minUnblockedDmg;
  const hpAfterCrackback = cpu.coreHealth - crackbackAfter.minUnblockedDmg;
  const buffer =
    difficulty === 'hard'
      ? opp.coreEnergy >= 3 || opp.hand.length >= 2
        ? 2
        : 1
      : 1;
  if (crackbackAfter.minUnblockedDmg > cpu.coreHealth - buffer) return false;
  if (difficulty === 'hard') {
    const atkDmg = opts?.atkDmg ?? getCombatDamageValue(state, candidate);
    const atkDef = opts?.atkDef ?? getRemainingDefense(state, candidate);
    const unblockable =
      opts?.unblockable ??
      (isCharacterUnblockable(state, candidate) || Boolean(candidate.blinkDirectDamageActive));
    if (unblockable) {
      if (delta >= atkDmg + 3 && hpAfterCrackback < 6) return false;
    } else {
      const oppReadyBlockers = getReadyDefenders(state, getOpponentId(cpuPlayerId));
      const maxOppBlockerPow = oppReadyBlockers.reduce(
        (m, b) => Math.max(m, getCombatDamageValue(state, b)),
        0
      );
      const survivesAny = oppReadyBlockers.length === 0 || atkDef > maxOppBlockerPow;
      if (delta >= 3 && hpAfterCrackback < 8 && !survivesAny) return false;
      if (delta >= 2 && opp.board.length >= 2 && hpAfterCrackback <= 6) return false;
    }
  }
  return true;
}

function chooseDanteStyleSwitchBranch(
  state: GameState,
  cpuPlayerId: PlayerId,
  dante: BoardCharacter
): 0 | 1 | 2 {
  const oppId = getOpponentId(cpuPlayerId);
  const cpu = state.players[cpuPlayerId];
  const opp = state.players[oppId];
  const dantePow = getCombatDamageValue(state, dante);
  const danteDef = getRemainingDefense(state, dante);
  const alreadyUnblockable = isCharacterUnblockable(state, dante);
  const canAttackNow = canCombatOccurThisTurn(state) && !dante.exhausted;
  const isTrapped = Boolean(dante.trappedByFalseMercy);
  const oppReadyBlockers = getReadyDefenders(state, oppId);
  const oppCanBlock = oppReadyBlockers.length > 0;
  const oppMaxAtkPow = opp.board.reduce(
    (m, c) => Math.max(m, getCombatDamageValue(state, c)),
    0
  );
  const maxOppBlockerPow = oppReadyBlockers.reduce(
    (m, b) => Math.max(m, getCombatDamageValue(state, b)),
    0
  );
  const oppHasPowMatchingDef = opp.board.some(
    (c) => getCombatDamageValue(state, c) === danteDef
  );
  const oppHasExactBlockerDef = oppReadyBlockers.some(
    (c) => getRemainingDefense(state, c) === dantePow + 1
  );
  const oppHasExactBlockerKill = oppReadyBlockers.some(
    (c) => getCombatDamageValue(state, c) === danteDef
  );
  const oppHasStonewallBlocker = oppReadyBlockers.some(
    (b) => getRemainingDefense(state, b) > dantePow && getCombatDamageValue(state, b) >= danteDef
  );

  // Immediate lethal checks when Dante can legally and safely attack
  if (canAttackNow && !isTrapped) {
    if (!alreadyUnblockable && oppCanBlock && dantePow >= opp.coreHealth) {
      return 2;
    }
    if ((alreadyUnblockable || !oppCanBlock) && dantePow + 1 >= opp.coreHealth) {
      return 0;
    }
  }

  // Score Swordmaster (+1 Power), Royal Guard (+1 Defense), Trickster (Unblockable)
  const powerScore =
    1 +
    (canAttackNow && !isTrapped && oppHasExactBlockerDef ? 4 : 0) +
    (canAttackNow &&
    !isTrapped &&
    oppCanBlock &&
    oppReadyBlockers.every((b) => getRemainingDefense(state, b) <= dantePow)
      ? 2.5
      : 0) +
    (canAttackNow && !isTrapped && oppCanBlock && danteDef > maxOppBlockerPow ? 2.5 : 0) +
    (opp.board.some((c) => getRemainingDefense(state, c) === dantePow + 1) ? 1.5 : 0) +
    (opp.coreHealth <= dantePow + 3 ? 1 : 0);

  const defenseScore =
    0.5 +
    (oppHasPowMatchingDef ? 5 : 0) +
    (canAttackNow && !isTrapped && oppHasExactBlockerKill ? 2 : 0) +
    (cpu.coreHealth <= 10 ? 1.5 : 0) +
    ((isTrapped || !canAttackNow) && oppMaxAtkPow >= danteDef ? 2 : 0) +
    (oppMaxAtkPow >= danteDef && opp.board.length >= 2 ? 1 : 0);

  // Never pick Unblockable when trapped by False Mercy, unable to attack, already unblockable, or facing no blockers
  const unblockableAllowed = canAttackNow && !isTrapped && oppCanBlock && !alreadyUnblockable;
  const unblockableScore = unblockableAllowed
    ? 1.5 +
      (opp.coreHealth <= dantePow + 2 ? 6 : 0) +
      (oppHasStonewallBlocker ? 3.5 : maxOppBlockerPow >= danteDef ? 1.5 : 0) +
      (dantePow >= 4 ? 1.5 : 0) -
      (cpu.coreHealth <= 8 && oppMaxAtkPow >= danteDef ? 2 : 0)
    : Number.NEGATIVE_INFINITY;

  if (unblockableScore > powerScore && unblockableScore > defenseScore) return 2;
  if (defenseScore > powerScore) return 1;
  return 0;
}

function pickBestBoogieWoogieTarget(
  state: GameState,
  cpuPlayerId: PlayerId,
  todo: BoardCharacter,
  legalOpp: BoardCharacter[],
  difficulty: CpuDifficulty,
  todoTappingExposesLethal: boolean
): BoardCharacter | null {
  if (difficulty === 'easy' || legalOpp.length === 0) return null;
  const cpu = state.players[cpuPlayerId];
  const readyDefsCount = getReadyDefenders(state, cpuPlayerId).length;
  const todoDoomed = Boolean(todo.trappedByFalseMercy || todo.defeatAtEndOfTurn);

  const effectiveTodoValue =
    scoreThreat(state, todo) -
    (todo.trappedByFalseMercy ? 6 : 0) -
    (todo.defeatAtEndOfTurn ? 9 : 0);

  const minGainThreshold = todoDoomed
    ? difficulty === 'hard'
      ? 0
      : 0.5
    : difficulty === 'hard'
      ? 2.5
      : 3.5;

  let bestTarget: BoardCharacter | null = null;
  let bestGain = Number.NEGATIVE_INFINITY;

  for (const cand of legalOpp) {
    if (!canActivateCharacterAbility(state, cpuPlayerId, todo.instanceId, '040_boogie_woogie', [cand.instanceId])) {
      continue;
    }
    const candReady = !cand.tapped && !cand.exhausted;
    // If swapping Todo out for a tapped/exhausted target drops our guard to lethal, skip unless we're taking their lethal threat
    if (todoTappingExposesLethal && !candReady && getCombatDamageValue(state, cand) < cpu.coreHealth) {
      continue;
    }
    let candValue =
      scoreThreat(state, cand) -
      (cand.trappedByFalseMercy ? 6 : 0) -
      (cand.defeatAtEndOfTurn ? 9 : 0);

    // Opponent always receives a tapped Todo, so stealing an untapped/unexhausted piece is a strong tempo swing
    if (candReady) {
      candValue += 1.5;
    } else if (cpu.coreHealth <= 8 && readyDefsCount <= 1) {
      candValue -= 1.5;
    }

    const netGain = candValue - effectiveTodoValue;
    if (netGain >= minGainThreshold && netGain > bestGain) {
      bestGain = netGain;
      bestTarget = cand;
    }
  }

  return bestTarget;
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

    if (cid === '036' && canCombatOccurThisTurn(state)) {
      const oppReadyBlockers = getReadyDefenders(state, getOpponentId(cpuPlayerId));
      const maxOppBlockerDef = oppReadyBlockers.reduce(
        (m, b) => Math.max(m, getRemainingDefense(state, b)),
        0
      );
      const maxOppBlockerPow = oppReadyBlockers.reduce(
        (m, b) => Math.max(m, getCombatDamageValue(state, b)),
        0
      );
      const scoredTargets = cpu.board
        .filter((b) => {
          if (b.tapped || b.exhausted || b.trappedByFalseMercy) return false;
          if (!checkCardPlayCondition(state, cpuPlayerId, card, [b.instanceId])) return false;
          const bonus = getCardById(b.cardId)?.series === 'RWBY' ? 2 : 1;
          const buffedDmg = getCombatDamageValue(state, b) + bonus;
          const buffedDef = getRemainingDefense(state, b) + bonus;
          if (buffedDmg <= 0) return false;
          const unblockableOrBlink =
            isCharacterUnblockable(state, b) || Boolean(b.blinkDirectDamageActive);
          const isLethal =
            (unblockableOrBlink || oppReadyBlockers.length === 0) &&
            buffedDmg >= opp.coreHealth;
          if (
            difficulty !== 'easy' &&
            !isLethal &&
            !isSafeToCommitAttacker(state, cpuPlayerId, difficulty, b, {
              atkDmg: buffedDmg,
              atkDef: buffedDef,
              unblockable: unblockableOrBlink,
            })
          ) {
            return false;
          }
          if (difficulty !== 'easy' && oppReadyBlockers.length > 0 && !unblockableOrBlink) {
            const survivesAny = buffedDef > maxOppBlockerPow;
            const tradesUpOrKills = buffedDmg >= maxOppBlockerDef;
            const oppHasCleanKill = oppReadyBlockers.some(
              (o) =>
                getRemainingDefense(state, o) > buffedDmg &&
                getCombatDamageValue(state, o) >= buffedDef
            );
            if (!survivesAny && !tradesUpOrKills) return false;
            if (difficulty === 'hard' && oppHasCleanKill && !survivesAny) return false;
          }
          return true;
        })
        .sort((a, b) => {
          const scoreBuffTarget = (ch: BoardCharacter) => {
            const bonus = getCardById(ch.cardId)?.series === 'RWBY' ? 2 : 1;
            const unblockableOrBlink =
              isCharacterUnblockable(state, ch) || Boolean(ch.blinkDirectDamageActive);
            return (
              bonus * 10 +
              (unblockableOrBlink ? 12 : 0) +
              getCombatDamageValue(state, ch) * 2
            );
          };
          return scoreBuffTarget(b) - scoreBuffTarget(a);
        });
      if (scoredTargets[0]) {
        return {
          type: 'PLAY_ACTION_CARD',
          playerId: cpuPlayerId,
          cardId: cid,
          targetIds: [scoredTargets[0].instanceId],
        };
      }
    }

    if (cid === '088' && difficulty !== 'easy') {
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

    if (difficulty !== 'easy' && cid === '008' && canCombatOccurThisTurn(state)) {
      const oppHasBlockers = getReadyDefenders(state, getOpponentId(cpuPlayerId)).length > 0;
      if (oppHasBlockers) {
        const brave = cpu.board
          .filter((b) => {
            if (
              b.tapped ||
              b.exhausted ||
              b.trappedByFalseMercy ||
              isCharacterUnblockable(state, b) ||
              getCardById(b.cardId)?.class !== 'Brave'
            ) {
              return false;
            }
            const dmg = getCombatDamageValue(state, b);
            if (dmg < 2) return false;
            const isLethal = dmg >= opp.coreHealth;
            return (
              isLethal ||
              isSafeToCommitAttacker(state, cpuPlayerId, difficulty, b, {
                atkDmg: dmg,
                unblockable: true,
              })
            );
          })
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
    }

    // Hard: 010 buff a ready Fast character on combat turns when opponent has blockers
    if (difficulty === 'hard' && cid === '010' && state.turnNumber > 1) {
      const oppHasBlockers = getReadyDefenders(state, getOpponentId(cpuPlayerId)).length > 0;
      if (oppHasBlockers) {
        const fastAlly = cpu.board
          .filter(
            (b) =>
              !b.tapped &&
              !b.exhausted &&
              !b.blinkDirectDamageActive &&
              !isCharacterUnblockable(state, b) &&
              getCardById(b.cardId)?.class === 'Fast'
          )
          .sort((a, b) => getCombatDamageValue(state, b) - getCombatDamageValue(state, a))[0];
        if (
          fastAlly &&
          getCombatDamageValue(state, fastAlly) >= 2 &&
          checkCardPlayCondition(state, cpuPlayerId, card, [fastAlly.instanceId])
        ) {
          return {
            type: 'PLAY_ACTION_CARD',
            playerId: cpuPlayerId,
            cardId: cid,
            targetIds: [fastAlly.instanceId],
          };
        }
      }
    }

    // Hard: 013 Over-Power (don't waste energy pumping a blockable unit unless it breaks through)
    if (difficulty === 'hard' && cid === '013' && state.turnNumber > 1 && cpu.coreEnergy >= 2) {
      const oppHasBlockers = getReadyDefenders(state, getOpponentId(cpuPlayerId)).length > 0;
      const strongReady = cpu.board
        .filter(
          (b) =>
            !b.tapped &&
            !b.exhausted &&
            getCardById(b.cardId)?.class === 'Strong' &&
            (!oppHasBlockers || isCharacterUnblockable(state, b) || b.blinkDirectDamageActive)
        )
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

  const readyDefsAll = getReadyDefenders(state, cpuPlayerId);
  const crackbackHoldAll = estimateOpponentCrackback(state, cpuPlayerId, readyDefsAll);
  const tappingExposesLethal = (ch: BoardCharacter) => {
    if (difficulty !== 'hard' || opp.board.length === 0) return false;
    if (crackbackHoldAll.minUnblockedDmg >= cpu.coreHealth) return false;
    const withoutCh = readyDefsAll.filter((d) => d.instanceId !== ch.instanceId);
    const cbAfter = estimateOpponentCrackback(state, cpuPlayerId, withoutCh);
    return cbAfter.minUnblockedDmg >= cpu.coreHealth;
  };

  for (const ch of cpu.board) {
    if (ch.tapped || ch.exhausted || areAbilitiesNegated(state, ch)) continue;

    // Dante Style Switch untaps Dante immediately, so it is safe to evaluate even if buffed for combat
    if (
      difficulty !== 'easy' &&
      canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '081_style_switch')
    ) {
      return {
        type: 'ACTIVATE_ABILITY',
        playerId: cpuPlayerId,
        instanceId: ch.instanceId,
        abilityId: '081_style_switch',
        branchIndex: chooseDanteStyleSwitchBranch(state, cpuPlayerId, ch),
      };
    }

    // Never tap away a character we already buffed to attack this turn (Bravado / Combat Ready)
    const committedToAttackThisTurn =
      canCombatOccurThisTurn(state) && (ch.unblockableThisTurn || ch.tempPowerMod > 0);
    if (committedToAttackThisTurn) continue;

    // Easy skips value/engine Tap abilities and early-turn ability chaining
    if (difficulty !== 'easy') {
      const skipForDefense = tappingExposesLethal(ch);
      if (!skipForDefense && canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '014_focus')) {
        return {
          type: 'ACTIVATE_ABILITY',
          playerId: cpuPlayerId,
          instanceId: ch.instanceId,
          abilityId: '014_focus',
        };
      }
      if (!skipForDefense && canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '062_box_of_scraps')) {
        return {
          type: 'ACTIVATE_ABILITY',
          playerId: cpuPlayerId,
          instanceId: ch.instanceId,
          abilityId: '062_box_of_scraps',
        };
      }
      if (!skipForDefense && canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '066_master_of_mystics')) {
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

        // On Hard, use Ruby Rose 1-dmg ping only to finish off a 1-def threat (damage resets each turn)
        const pingTarget = legalOpp
          .filter((t) => getRemainingDefense(state, t) <= 1)
          .sort((a, b) => scoreThreat(state, b) - scoreThreat(state, a))[0];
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
                : abId === '086_teleport'
                  ? legalOpp.find((c) => getEffectivePower(state, c) > 0 || scoreThreat(state, c) >= 4)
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

    // Aoi Todo (040) Boogie Woogie: swap Todo for a stronger/higher-value opponent character, or offload a trapped/doomed Todo
    if (difficulty !== 'easy' && ch.cardId === '040') {
      const swapTarget = pickBestBoogieWoogieTarget(
        state,
        cpuPlayerId,
        ch,
        legalOpp,
        difficulty,
        tappingExposesLethal(ch)
      );
      if (swapTarget) {
        return {
          type: 'ACTIVATE_ABILITY',
          playerId: cpuPlayerId,
          instanceId: ch.instanceId,
          abilityId: '040_boogie_woogie',
          targetIds: [swapTarget.instanceId],
        };
      }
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

    const cpuEnergyGain = getProjectedEnergyGain(state, cpuPlayerId);
    const oppEnergyGain = getProjectedEnergyGain(state, oppId);
    const isUnblockedLethal = incomingUnblockedDamage >= cpu.coreHealth;

    const hurtsEnergyTempo = (b: BoardCharacter, killsAttacker: boolean, attacker: BoardCharacter) => {
      const blkGen = getEffectiveGenerations(state, b);
      if (blkGen <= 0) return false;
      const atkGen = killsAttacker ? getEffectiveGenerations(state, attacker) : 0;
      const cpuAfter = cpuEnergyGain - blkGen;
      const oppAfter = oppEnergyGain - atkGen;
      // Losing a generator is especially punishing when it drops us to 1/turn, leaves us behind
      // on energy generation, or starves us while we have little energy banked.
      return (
        (cpuAfter < oppAfter && cpuAfter <= 1) ||
        (cpuAfter < oppAfter && blkGen > atkGen) ||
        (cpu.coreEnergy <= 2 && cpuAfter <= 1 && blkGen > atkGen)
      );
    };

    const compareChumpPriority = (a: BoardCharacter, b: BoardCharacter) => {
      const genDiff = getEffectiveGenerations(state, a) - getEffectiveGenerations(state, b);
      if (genDiff !== 0) return genDiff;
      return scoreThreat(state, a) - scoreThreat(state, b);
    };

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
      // Avoid trading away a key energy generator while healthy if doing so leaves us behind on energy.
      const tradeMargin = difficulty === 'hard' ? 0.5 : 1;
      const canAbsorbTradeDamage = cpu.coreHealth - atkDmg > 6;
      const trader = available
        .filter(
          (b) =>
            getCombatDamageValue(state, b) >= atkDef &&
            scoreThreat(state, attacker) >= scoreThreat(state, b) - tradeMargin &&
            !(canAbsorbTradeDamage && hurtsEnergyTempo(b, true, attacker))
        )
        .sort((a, b) => compareChumpPriority(a, b))[0];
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
        const sortedAvail = [...available].sort((a, b) => compareChumpPriority(a, b));
        for (let i = 0; i < sortedAvail.length; i++) {
          for (let j = i + 1; j < sortedAvail.length; j++) {
            const b1 = sortedAvail[i];
            const b2 = sortedAvail[j];
            const combinedPow = getCombatDamageValue(state, b1) + getCombatDamageValue(state, b2);
            const killsAttacker = combinedPow >= atkDef;
            const savesLife = isUnblockedLethal || cpu.coreHealth - atkDmg <= 5;
            if (
              killsAttacker &&
              (savesLife ||
                (scoreThreat(state, attacker) >= scoreThreat(state, b1) + 2 &&
                  !hurtsEnergyTempo(b1, true, attacker)))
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

      // 4. Chump block ONLY when taking the hit is lethal, puts Core Health in danger,
      // or a disposable body (no meaningful energy-gen loss) can soak a massive hit.
      // It is better to take non-lethal Core damage than sacrifice a generator and fall behind in energy.
      if (isUnblockedLethal) {
        const chump = [...available].sort(compareChumpPriority)[0];
        if (chump) {
          return {
            type: 'DECLARE_BLOCKER',
            playerId: cpuPlayerId,
            attackerInstanceId: entry.attackerInstanceId,
            blockerInstanceId: chump.instanceId,
          };
        }
      } else {
        const hpAfterAll = cpu.coreHealth - incomingUnblockedDamage;
        const hpAfterThis = cpu.coreHealth - atkDmg;
        const lowLifeEmergency =
          hpAfterAll <= (difficulty === 'hard' ? 4 : 5) || hpAfterThis <= 3;

        if (lowLifeEmergency) {
          const chump = [...available].sort(compareChumpPriority)[0];
          if (chump) {
            return {
              type: 'DECLARE_BLOCKER',
              playerId: cpuPlayerId,
              attackerInstanceId: entry.attackerInstanceId,
              blockerInstanceId: chump.instanceId,
            };
          }
        } else {
          const massiveHitThreshold = difficulty === 'hard' ? 5 : 6;
          // Blink deals direct Core damage even when blocked, so never chump-block it purely to soak Core damage
          if (!attacker.blinkDirectDamageActive && cpu.coreHealth <= 12 && atkDmg >= massiveHitThreshold) {
            const disposableChump = [...available]
              .filter(
                (b) =>
                  getEffectiveGenerations(state, b) === 0 &&
                  !hurtsEnergyTempo(b, false, attacker)
              )
              .sort(compareChumpPriority)[0];
            if (disposableChump) {
              return {
                type: 'DECLARE_BLOCKER',
                playerId: cpuPlayerId,
                attackerInstanceId: entry.attackerInstanceId,
                blockerInstanceId: disposableChump.instanceId,
              };
            }
          }
        }
      }

      // 4b. Emergency lethal soak: multi-block with any ready blocker that still has defense left to survive Pair 1
      if (isUnblockedLethal && alreadyAssigned.length > 0) {
        const lethalSoak = [...alreadyAssigned]
          .filter((b) => getEffectiveBlockRemDef(b) > 0)
          .sort((a, b) => {
            const defDiff = getEffectiveBlockRemDef(b) - getEffectiveBlockRemDef(a);
            if (defDiff !== 0) return defDiff;
            return compareChumpPriority(a, b);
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
        const atkDmg = getCombatDamageValue(state, attacker);
        const atkDef = getRemainingDefense(state, attacker);
        const existingPower = getCombatDamageValue(state, existingBlocker);
        if (existingPower >= atkDef) continue; // Already killing it

        const helper = [...remainingBlockers]
          .sort(compareChumpPriority)
          .find(
            (b) =>
              existingPower + getCombatDamageValue(state, b) >= atkDef &&
              scoreThreat(state, attacker) >=
                scoreThreat(state, b) + (difficulty === 'hard' ? 0 : 1) &&
              !(
                cpu.coreHealth > 8 &&
                getEffectiveBlockRemDef(b) <= atkDmg &&
                hurtsEnergyTempo(b, true, attacker)
              )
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
        const reactionCard = [...cpu.hand]
          .filter(
            (cid) => !cpu.lockedHandCardIds.includes(cid) && getCardById(cid)?.type === 'Reaction Card'
          )
          .sort((a, b) => scoreReactionSetPriority(b) - scoreReactionSetPriority(a))[0];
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
    const committedIds = new Set(state.pendingAttack.map((a) => a.attackerInstanceId));
    const committedAtkPower = state.pendingAttack.reduce((sum, a) => {
      const ch = cpu.board.find((c) => c.instanceId === a.attackerInstanceId);
      return sum + (ch ? getCombatDamageValue(state, ch) : 0);
    }, 0);

    const readyDefenders = getReadyDefenders(state, cpuPlayerId, committedIds);
    const crackbackBefore = estimateOpponentCrackback(state, cpuPlayerId, readyDefenders);
    const inevitableCrackbackLoss =
      opp.board.length > 0 && crackbackBefore.minUnblockedDmg >= cpu.coreHealth;

    const isBlockAwareSafe = (atk: BoardCharacter, buffer: number): { safe: boolean; crackbackAfter: CrackbackEstimate; delta: number } => {
      if (inevitableCrackbackLoss || opp.board.length === 0) {
        return { safe: true, crackbackAfter: crackbackBefore, delta: 0 };
      }
      const remainingDefs = readyDefenders.filter((d) => d.instanceId !== atk.instanceId);
      const crackbackAfter = estimateOpponentCrackback(state, cpuPlayerId, remainingDefs);
      const delta = crackbackAfter.minUnblockedDmg - crackbackBefore.minUnblockedDmg;
      const safe = crackbackAfter.minUnblockedDmg <= cpu.coreHealth - buffer;
      return { safe, crackbackAfter, delta };
    };

    if (difficulty === 'hard') {
      const nonTrapped = readyAttackers.filter((a) => !a.trappedByFalseMercy);

      const scoreAttackPriority = (a: BoardCharacter) => {
        const dmg = getCombatDamageValue(state, a);
        const def = getRemainingDefense(state, a);
        const unblockableOrBlink =
          isCharacterUnblockable(state, a) || Boolean(a.blinkDirectDamageActive);
        const survivesAll = oppReadyBlockers.length === 0 || def > maxOppBlockerPow;
        const doubleAtk = canCharacterAttackTwice(state, a) ? 1 : 0;
        // Prefer guaranteed damage & clean survivors first, then bigger power to break multi-blocks,
        // while slightly preferring to keep our highest-defense blocker available if attack power ties.
        return (
          (unblockableOrBlink ? 100 : 0) +
          (survivesAll ? 50 : 0) +
          (a.tempPowerMod > 0 ? 25 : 0) +
          doubleAtk * 15 +
          dmg * 4 -
          def * 0.5
        );
      };

      const prioritized = [...nonTrapped].sort(
        (a, b) => scoreAttackPriority(b) - scoreAttackPriority(a)
      );
      const powerSorted = [...nonTrapped].sort(
        (a, b) => getCombatDamageValue(state, b) - getCombatDamageValue(state, a)
      );

      // 1. If swinging all-out guarantees lethal even under opponent's best blocks, send everyone (biggest first)!
      if (powerSorted.length > 0 && canGuaranteedLethal(state, cpuPlayerId, powerSorted, oppReadyBlockers)) {
        return {
          type: 'DECLARE_ATTACKER',
          playerId: cpuPlayerId,
          attackerInstanceId: powerSorted[0].instanceId,
        };
      }

      // 2. Compute safety buffer (stay out of ping/burn lethal range when opponent has energy or cards)
      const safeBuffer = opp.coreEnergy >= 3 || opp.hand.length >= 2 ? 2 : 1;
      const totalSwarmPower =
        committedAtkPower +
        nonTrapped.reduce((sum, a) => sum + getCombatDamageValue(state, a), 0);
      const oppBestBlockerThreat = oppReadyBlockers.reduce(
        (m, b) => Math.max(m, scoreThreat(state, b)),
        0
      );
      const oppHasFormBlocker = oppReadyBlockers.some(
        (b) => getCardById(b.cardId)?.type === 'Character Form'
      );

      const smartAttackers = prioritized.filter((atk) => {
        const atkDmg = getCombatDamageValue(state, atk);
        const atkDef = getRemainingDefense(state, atk);
        const unblockableOrBlink =
          isCharacterUnblockable(state, atk) || Boolean(atk.blinkDirectDamageActive);

        // Must-race mode: if even holding back every defender still dies on board, swing aggressively
        if (inevitableCrackbackLoss) {
          return true;
        }

        // Strict block-aware crackback check: never exhaust a character if doing so exposes lethal/near-lethal crackback
        const { safe, crackbackAfter, delta } = isBlockAwareSafe(atk, safeBuffer);
        if (!safe) {
          return false;
        }

        // Unblockable / Blink deals guaranteed Core damage — swing as long as crackback stays safe
        if (unblockableOrBlink) {
          if (opp.coreHealth <= atkDmg) return true;
          // Broad crackback check: don't open huge unblocked damage for tiny poke when behind
          if (delta >= atkDmg + 3 && cpu.coreHealth - crackbackAfter.minUnblockedDmg < 6) {
            return false;
          }
          return true;
        }

        // Open board: swing safely
        if (oppReadyBlockers.length === 0) {
          return true;
        }

        const oppHasCleanKill = oppReadyBlockers.some(
          (b) => getRemainingDefense(state, b) > atkDmg && getCombatDamageValue(state, b) >= atkDef
        );
        const survivesAnyBlock = atkDef > maxOppBlockerPow;
        const canTradeUpOrEven =
          atkDmg >= maxOppBlockerDef && oppBestBlockerThreat >= scoreThreat(state, atk) - 1;
        const swarmOverwhelms =
          nonTrapped.length + state.pendingAttack.length > oppReadyBlockers.length &&
          totalSwarmPower >= totalOppBlockerDef &&
          (totalSwarmPower > totalOppBlockerDef + 1 ||
            opp.coreHealth <= 6 ||
            oppHasFormBlocker);

        // Broad block-awareness: don't drop our guard into a dangerous crackback swing just for 0 Core damage / an even block
        const hpAfterCrackback = cpu.coreHealth - crackbackAfter.minUnblockedDmg;
        if (
          delta >= 3 &&
          hpAfterCrackback < 8 &&
          !swarmOverwhelms &&
          !survivesAnyBlock
        ) {
          return false;
        }
        // On full/stalled boards near lethal, don't exhaust a blocker into a neutral/losing block that opens up big crackback
        if (
          delta >= 2 &&
          opp.board.length >= 2 &&
          hpAfterCrackback <= 6 &&
          !(canTradeUpOrEven && oppBestBlockerThreat > scoreThreat(state, atk) + 1.5)
        ) {
          return false;
        }

        if (survivesAnyBlock) return true;
        if (canTradeUpOrEven && !oppHasCleanKill) return true;
        if (swarmOverwhelms) return true;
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

    // Medium: also block-aware against lethal crackback and avoids suicidal free losses
    const mediumNonTrapped = readyAttackers.filter((a) => !a.trappedByFalseMercy);
    const totalMediumSwarmPower =
      committedAtkPower +
      mediumNonTrapped.reduce((sum, a) => sum + getCombatDamageValue(state, a), 0);

    if (
      mediumNonTrapped.length > 0 &&
      canGuaranteedLethal(state, cpuPlayerId, mediumNonTrapped, oppReadyBlockers)
    ) {
      return {
        type: 'DECLARE_ATTACKER',
        playerId: cpuPlayerId,
        attackerInstanceId: [...mediumNonTrapped].sort(
          (a, b) => getCombatDamageValue(state, b) - getCombatDamageValue(state, a)
        )[0].instanceId,
      };
    }

    const safeAttackers = mediumNonTrapped
      .filter((atk) => {
        if (!inevitableCrackbackLoss && !isBlockAwareSafe(atk, 1).safe) {
          return false;
        }
        if (isCharacterUnblockable(state, atk) || atk.blinkDirectDamageActive) return true;
        if (oppReadyBlockers.length === 0) return true;
        const atkDmg = getCombatDamageValue(state, atk);
        const atkDef = getRemainingDefense(state, atk);
        const oppHasCleanKill = oppReadyBlockers.some(
          (b) => getRemainingDefense(state, b) > atkDmg && getCombatDamageValue(state, b) >= atkDef
        );
        // Attack if we survive the biggest blocker, trade cleanly (not eaten for free), or can punch through
        if (atkDef > maxOppBlockerPow) return true;
        if (atkDmg >= maxOppBlockerDef && !oppHasCleanKill) return true;
        if (
          readyAttackers.length + state.pendingAttack.length > oppReadyBlockers.length &&
          totalMediumSwarmPower > maxOppBlockerDef
        ) {
          return true;
        }
        return false;
      })
      .sort((a, b) => getCombatDamageValue(state, b) - getCombatDamageValue(state, a));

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
    const handLimit = getEffectiveRules(state).handSizeLimit;
    if (handLimit !== null && cpu.hand.length > handLimit) {
      const targetHand = getHandDiscardTarget(handLimit);
      const numToDiscard = cpu.hand.length - targetHand;
      const scored = cpu.hand
        .map((cid, idx) => ({
          cid,
          idx,
          value: scoreHandKeepValue(state, cpuPlayerId, cid, difficulty),
        }))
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
