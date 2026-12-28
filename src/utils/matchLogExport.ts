import { getCardById } from '@/src/data/cardCatalog';
import {
  getEffectiveDefense,
  getRemainingDefense,
} from '@/src/engine/effects';
import {
  BoardCharacter,
  CardId,
  Deck,
  GameAction,
  GameState,
  PlayerId,
  TurnPhase,
} from '@/src/engine/types';
import type { CoreForgeReplay, ReplayStep } from '@/src/utils/replayStorage';

/**
 * Copies text to the clipboard using the async Clipboard API when available,
 * with a hidden-textarea execCommand fallback for restricted mobile WebViews / PWAs.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export function formatPhaseShort(phase: TurnPhase): string {
  switch (phase) {
    case 'SETUP':
      return 'Setup';
    case 'DRAW':
      return 'Draw';
    case 'MAIN':
      return 'Main';
    case 'COMBAT_DECLARE_ATTACKERS':
      return 'Attack';
    case 'COMBAT_DECLARE_BLOCKERS':
      return 'Block';
    case 'COMBAT_DAMAGE':
      return 'Damage';
    case 'END':
      return 'End';
  }
}

/**
 * Extracts newly appended entries between two consecutive state.log arrays,
 * accounting for the engine's 120-entry sliding window cap.
 */
export function diffStateLog(
  prevLog: readonly string[],
  nextLog: readonly string[]
): string[] {
  if (nextLog.length === 0 || nextLog === prevLog) return [];
  if (prevLog.length === 0) return [...nextLog];

  // Fast path: no window eviction occurred
  if (nextLog.length >= prevLog.length) {
    let matchesPrefix = true;
    for (let i = 0; i < prevLog.length; i++) {
      if (prevLog[i] !== nextLog[i]) {
        matchesPrefix = false;
        break;
      }
    }
    if (matchesPrefix) {
      return nextLog.slice(prevLog.length);
    }
  }

  // Sliding-window path: find the largest overlap where a suffix of prevLog equals a prefix of nextLog
  const maxOverlap = Math.min(prevLog.length, nextLog.length);
  for (let overlap = maxOverlap; overlap >= 1; overlap--) {
    const prevStart = prevLog.length - overlap;
    let ok = true;
    for (let k = 0; k < overlap; k++) {
      if (prevLog[prevStart + k] !== nextLog[k]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      return nextLog.slice(overlap);
    }
  }

  return [...nextLog];
}

function stripTurnPrefix(line: string): string {
  return line.replace(/^\[T\d+\]\s*/, '').trim();
}

function cardName(cardId: CardId): string {
  return getCardById(cardId)?.name ?? cardId;
}

function diffAddedCards(prev: readonly CardId[], next: readonly CardId[]): CardId[] {
  const counts = new Map<CardId, number>();
  for (const cid of prev) counts.set(cid, (counts.get(cid) ?? 0) + 1);
  const added: CardId[] = [];
  for (const cid of next) {
    const rem = counts.get(cid) ?? 0;
    if (rem > 0) {
      counts.set(cid, rem - 1);
    } else {
      added.push(cid);
    }
  }
  return added;
}

function findCharName(state: GameState, instanceId: string): string | null {
  for (const pid of ['player1', 'player2'] as PlayerId[]) {
    const found = state.players[pid].board.find((c) => c.instanceId === instanceId);
    if (found) return cardName(found.cardId);
  }
  return null;
}

function resolveTargetNames(state: GameState, ids: readonly string[] | undefined): string[] {
  if (!ids || ids.length === 0) return [];
  const names: string[] = [];
  for (const id of ids) {
    const boardName = findCharName(state, id);
    if (boardName) {
      names.push(boardName);
      continue;
    }
    const def = getCardById(id);
    if (def) names.push(def.name);
  }
  return names;
}

function formatEnergyDelta(prevE: number, nextE: number): string {
  const delta = nextE - prevE;
  if (delta === 0) return '';
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta}E (${prevE}→${nextE}/10)`;
}

function formatCharSnapshot(state: GameState, ch: BoardCharacter): string {
  const rem = getRemainingDefense(state, ch);
  const maxDef = getEffectiveDefense(state, ch);
  const flags: string[] = [];
  if (ch.tapped) flags.push('tapped');
  if (ch.exhausted) flags.push('exhausted');
  const flagStr = flags.length > 0 ? `, ${flags.join('/')}` : '';
  return `${cardName(ch.cardId)} ${rem}/${maxDef}${flagStr}`;
}

export function formatBoardSnapshot(state: GameState, label?: string): string {
  const p1 = state.players.player1;
  const p2 = state.players.player2;
  const prefix = label ? `[${label}]` : `[End of T${state.turnNumber}]`;
  const fmtPlayer = (pid: PlayerId) => {
    const p = state.players[pid];
    const boardStr =
      p.board.length > 0
        ? p.board.map((c) => formatCharSnapshot(state, c)).join(', ')
        : '(empty)';
    return `${p.name}: ${boardStr} [${p.coreEnergy}E, ${p.hand.length}H]`;
  };
  return `${prefix} Core ${p1.coreHealth}–${p2.coreHealth} · ${fmtPlayer('player1')} · ${fmtPlayer('player2')}`;
}

export function formatDeckList(deck: Deck): string {
  const total = deck.entries.reduce((sum, e) => sum + e.quantity, 0);
  const sorted = [...deck.entries].sort((a, b) => cardName(a.cardId).localeCompare(cardName(b.cardId)));
  const items = sorted.map((e) => `${e.quantity}x ${cardName(e.cardId)}`).join(', ');
  return `${deck.name} (${total}): ${items}`;
}

/**
 * Computes rich, condensed detail lines and a crisp summary for a single
 * (prevState, action, nextState) transition. Works retroactively on older replays
 * because it derives missing details (drawn cards, set cards, targets, energy
 * deltas, Core HP changes, combat results, passives) directly from state diffs.
 */
export function buildDetailedStepBreakdown(
  prev: GameState,
  next: GameState,
  action: GameAction
): { summary: string; details: string[]; phaseLabel: string } {
  const actorId = action.playerId;
  const oppId: PlayerId = actorId === 'player1' ? 'player2' : 'player1';
  const actorName = prev.players[actorId]?.name ?? actorId;
  const p1Prev = prev.players.player1;
  const p2Prev = prev.players.player2;
  const p1Next = next.players.player1;
  const p2Next = next.players.player2;

  const rawNewLogs = diffStateLog(prev.log, next.log).map(stripTurnPrefix);
  const lines: string[] = [];

  // 1. Primary action line (with card, ability, targets, drawn/set identity, energy delta)
  const actorPrevE = prev.players[actorId].coreEnergy;
  const actorNextE = next.players[actorId].coreEnergy;
  const eDeltaStr = formatEnergyDelta(actorPrevE, actorNextE);

  let phaseLabel = formatPhaseShort(prev.phase);

  if (action.type === 'ADVANCE_PHASE') {
    if (prev.phase === 'SETUP') {
      phaseLabel = 'Setup';
      const setupLine = rawNewLogs.find((l) => l.includes('Setup:'));
      if (setupLine) {
        lines.push(setupLine);
      } else {
        lines.push(`${actorName} Setup${eDeltaStr ? `: ${eDeltaStr}` : ''}`);
      }
      for (const l of rawNewLogs) {
        if (l !== setupLine) lines.push(l);
      }
    } else if (prev.phase === 'DRAW') {
      phaseLabel = 'Draw';
      const drawn = diffAddedCards(prev.players[actorId].hand, next.players[actorId].hand);
      if (drawn.length > 0) {
        lines.push(`${actorName} draws ${drawn.map(cardName).join(', ')}`);
      } else if (prev.players[actorId].deck.length === 0) {
        lines.push(`${actorName}'s deck is empty — no card drawn`);
      } else {
        lines.push(`${actorName} draws 1 card`);
      }
      for (const l of rawNewLogs) {
        if (!/draws 1 card/i.test(l) && !/deck is empty — no card drawn/i.test(l)) {
          lines.push(l);
        }
      }
    } else if (prev.phase === 'COMBAT_DECLARE_BLOCKERS') {
      phaseLabel = 'Block';
      // Older/direct advance through blockers
      const hasBlockLog = rawNewLogs.some((l) => /No block on|blocks /i.test(l));
      if (!hasBlockLog && prev.pendingAttack.length > 0) {
        const parts = prev.pendingAttack.map((pair) => {
          const atkName = findCharName(prev, pair.attackerInstanceId) ?? 'Attacker';
          if (pair.blockerInstanceIds.length === 0) return `No block on ${atkName}`;
          const blkNames = pair.blockerInstanceIds
            .map((bid) => findCharName(prev, bid) ?? 'Blocker')
            .join(' + ');
          return `${blkNames} blocks ${atkName}`;
        });
        lines.push(`${prev.players[oppId].name}: ${parts.join(' · ')}`);
      }
      lines.push(...rawNewLogs);
    } else if (prev.phase === 'END') {
      phaseLabel = 'End';
      if (rawNewLogs.length > 0) {
        lines.push(...rawNewLogs);
      } else {
        lines.push(`${actorName} ended turn`);
      }
    } else {
      phaseLabel = formatPhaseShort(prev.phase);
      if (rawNewLogs.length > 0) {
        lines.push(...rawNewLogs);
      } else {
        lines.push(`${actorName} → ${formatPhaseShort(next.phase)} (T${next.turnNumber})`);
      }
    }
  } else if (action.type === 'SET_CARD') {
    const slotNum = (action.slotIndex ?? next.players[actorId].setRow.length - 1) + 1;
    lines.push(`${actorName} sets ${cardName(action.cardId)} face-down (slot ${slotNum})`);
  } else if (action.type === 'PLAY_CORE_CHARACTER') {
    const suffix = eDeltaStr ? ` [${eDeltaStr}]` : '';
    if (rawNewLogs.length > 0) {
      lines.push(`${rawNewLogs[0]}${suffix && !rawNewLogs[0].includes('Energy') ? suffix : ''}`);
      lines.push(...rawNewLogs.slice(1));
    } else {
      lines.push(`${actorName} plays ${cardName(action.cardId)}${suffix}`);
    }
  } else if (action.type === 'PLAY_ACTION_CARD') {
    const def = getCardById(action.cardId);
    const tNames = resolveTargetNames(prev, action.targetIds);
    const targetStr = tNames.length > 0 ? ` → ${tNames.join(', ')}` : '';
    const isSetFlip = Boolean(action.setInstanceId);
    const costStr = eDeltaStr ? ` [${eDeltaStr}]` : '';
    const header = isSetFlip
      ? `${actorName} flips & plays set ${def?.name ?? action.cardId}${targetStr}${costStr}`
      : `${actorName} plays ${def?.name ?? action.cardId}${targetStr}${costStr}`;
    lines.push(header);
    // Append all subsequent effect/trigger/defeat lines (avoid repeating the initial play line)
    for (const l of rawNewLogs) {
      if (/^(.*) (flips and )?plays /i.test(l) && l.includes(def?.name ?? action.cardId)) {
        continue;
      }
      // Patch older replay removed-from-play lines that omitted the card name reason
      if (l.endsWith('is defeated and removed from play.')) {
        lines.push(`${l.slice(0, -1)} (${def?.name ?? action.cardId}).`);
      } else {
        lines.push(l);
      }
    }
  } else if (action.type === 'ACTIVATE_REACTION') {
    const setCard = prev.players[actorId].setRow.find((s) => s.instanceId === action.instanceId);
    const cName = setCard ? cardName(setCard.cardId) : 'Reaction';
    const tNames = resolveTargetNames(prev, action.targetIds);
    const targetStr = tNames.length > 0 ? ` → ${tNames.join(', ')}` : '';
    const costStr = eDeltaStr ? ` [${eDeltaStr}]` : '';
    lines.push(`${actorName} activates Reaction: ${cName}${targetStr}${costStr}`);
    for (const l of rawNewLogs) {
      if (/activates Reaction:/i.test(l)) continue;
      if (l.endsWith('is defeated and removed from play.')) {
        lines.push(`${l.slice(0, -1)} (${cName}).`);
      } else {
        lines.push(l);
      }
    }
  } else if (action.type === 'ACTIVATE_ABILITY') {
    const srcChar = prev.players[actorId].board.find((c) => c.instanceId === action.instanceId);
    const srcName =
      action.instanceId === 'fallen:084'
        ? 'Kyrie'
        : srcChar
          ? cardName(srcChar.cardId)
          : 'Character';
    const srcCard = srcChar ? getCardById(srcChar.cardId) : undefined;
    const effName =
      action.abilityId === '084_come_home_safe'
        ? 'Come Home Safe (While Fallen)'
        : srcCard?.effects?.find((e) => e.id === action.abilityId)?.name ??
          action.abilityId;
    const tNames = resolveTargetNames(prev, action.targetIds);
    const targetStr = tNames.length > 0 ? ` → ${tNames.join(', ')}` : '';
    const costStr = eDeltaStr ? ` [${eDeltaStr}]` : '';
    lines.push(`${actorName} activates ${srcName} — ${effName}${targetStr}${costStr}`);
    for (const l of rawNewLogs) {
      if (/activates .* — /i.test(l) || /Come Home Safe \(While Fallen\)/i.test(l)) continue;
      if (l.endsWith('is defeated and removed from play.')) {
        lines.push(`${l.slice(0, -1)} (${effName}).`);
      } else {
        lines.push(l);
      }
    }
  } else if (action.type === 'CONFIRM_BLOCKERS') {
    phaseLabel = 'Block';
    const hasBlockLog = rawNewLogs.some((l) => /No block on|blocks /i.test(l));
    if (!hasBlockLog && prev.pendingAttack.length > 0) {
      const parts = prev.pendingAttack.map((pair) => {
        const atkName = findCharName(prev, pair.attackerInstanceId) ?? 'Attacker';
        if (pair.blockerInstanceIds.length === 0) return `No block on ${atkName}`;
        const blkNames = pair.blockerInstanceIds
          .map((bid) => findCharName(prev, bid) ?? 'Blocker')
          .join(' + ');
        return `${blkNames} blocks ${atkName}`;
      });
      lines.push(`${actorName}: ${parts.join(' · ')}`);
    }
    lines.push(...rawNewLogs);
    if (lines.length === 0) {
      lines.push(`${actorName} confirmed blockers`);
    }
  } else if (action.type === 'PASS_PRIORITY') {
    if (rawNewLogs.length > 0) {
      if (prev.responseWindow?.stack.some((s) => s.kind === 'COMBAT_DAMAGE_STEP') || next.phase === 'END') {
        phaseLabel = 'Damage';
      }
      lines.push(...rawNewLogs);
    } else {
      lines.push(
        next.responseWindow
          ? `${actorName} passed priority`
          : `${actorName} passed — chain resolved`
      );
    }
  } else if (action.type === 'RESOLVE_INTERACTION') {
    const inter = prev.pendingInteraction;
    const title = inter?.title ?? 'effect choice';
    const addedToHand = diffAddedCards(prev.players[actorId].hand, next.players[actorId].hand);
    const chosenNames = resolveTargetNames(prev, action.selectedIds);
    if (rawNewLogs.length > 0) {
      for (const l of rawNewLogs) {
        if (inter?.title && /searched .* from deck\./i.test(l) && !l.includes(inter.title)) {
          lines.push(`${l.slice(0, -1)} (${inter.title}).`);
        } else {
          lines.push(l);
        }
      }
    } else if (addedToHand.length > 0) {
      lines.push(`${actorName} fetched ${addedToHand.map(cardName).join(', ')} (${title})`);
    } else if (chosenNames.length > 0) {
      lines.push(`${actorName} chose ${chosenNames.join(', ')} (${title})`);
    } else if (action.accept !== undefined) {
      lines.push(`${actorName} ${action.accept ? 'accepted' : 'declined'} ${title}`);
    } else {
      lines.push(`${actorName} resolved ${title}`);
    }
    // If Power of the Ancestors or another recursion returned cards without naming them in older replay logs
    if (
      addedToHand.length > 0 &&
      !lines.some((l) => addedToHand.some((cid) => l.includes(cardName(cid))))
    ) {
      lines.push(`Added to hand: ${addedToHand.map(cardName).join(', ')}`);
    }
  } else if (action.type === 'DECLARE_ATTACKER') {
    const atkName = findCharName(prev, action.attackerInstanceId) ?? 'Character';
    lines.push(`${actorName} declares attack with ${atkName}`);
    lines.push(...rawNewLogs);
  } else if (action.type === 'UNDECLARE_ATTACKER') {
    const atkName = findCharName(prev, action.attackerInstanceId) ?? 'Character';
    lines.push(`${actorName} cancels attack with ${atkName}`);
  } else if (action.type === 'CONFIRM_ATTACKERS') {
    if (next.pendingAttack.length > 0) {
      const names = next.pendingAttack
        .map((p) => findCharName(next, p.attackerInstanceId) ?? 'Character')
        .join(', ');
      lines.push(`${actorName} attacks with ${names}`);
    } else {
      lines.push(`${actorName} skipped combat`);
    }
    lines.push(...rawNewLogs);
  } else if (action.type === 'DECLARE_BLOCKER') {
    const atkName = findCharName(prev, action.attackerInstanceId) ?? 'Attacker';
    if (!action.blockerInstanceId) {
      lines.push(`${actorName} cleared blocker on ${atkName}`);
    } else {
      const blkName = findCharName(prev, action.blockerInstanceId) ?? 'Character';
      lines.push(`${actorName} assigns ${blkName} to block ${atkName}`);
    }
  } else if (action.type === 'UNDECLARE_BLOCKER') {
    const blkName = findCharName(prev, action.blockerInstanceId) ?? 'Blocker';
    lines.push(`${actorName} removes ${blkName} from blocking`);
  } else if (action.type === 'DISCARD_FOR_HAND_LIMIT') {
    lines.push(
      `${actorName} discards ${action.cardIds.map(cardName).join(', ')} (hand limit)`
    );
  } else if (action.type === 'TIMEOUT_TURN') {
    lines.push(...(rawNewLogs.length > 0 ? rawNewLogs : [`${actorName}'s turn timer expired`]));
  } else if (action.type === 'SET_TURN_TIMER') {
    lines.push(
      action.turnTimerSeconds
        ? `${actorName} set turn timer to ${action.turnTimerSeconds}s`
        : `${actorName} disabled turn timer`
    );
  } else if (action.type === 'FORFEIT') {
    lines.push(`${actorName} forfeited${action.reason ? ` (${action.reason})` : ''}`);
  }

  // Fallback for older replays: note any control swaps missed by logs
  const hasSwapLog = lines.some((l) => /swap|control/i.test(l));
  if (!hasSwapLog) {
    for (const ch of next.players.player1.board) {
      if (prev.players.player2.board.some((p) => p.instanceId === ch.instanceId)) {
        lines.push(`${cardName(ch.cardId)} moved to ${next.players.player1.name}'s control`);
      }
    }
    for (const ch of next.players.player2.board) {
      if (prev.players.player1.board.some((p) => p.instanceId === ch.instanceId)) {
        lines.push(`${cardName(ch.cardId)} moved to ${next.players.player2.name}'s control`);
      }
    }
  }

  // 2. Append Core Health totals whenever either player's Core Health changed
  const healthChanged =
    p1Prev.coreHealth !== p1Next.coreHealth || p2Prev.coreHealth !== p2Next.coreHealth;
  if (healthChanged) {
    lines.push(
      `Core Health: ${p1Next.name} ${p1Next.coreHealth}/20 · ${p2Next.name} ${p2Next.coreHealth}/20`
    );
  }

  // 3. Build crisp summary for the ReplayViewer Steps drawer
  const summary = lines.join(' — ');
  return { summary, details: lines, phaseLabel };
}

/**
 * Formats an active game's battle log in strict chronological order (oldest first).
 */
export function formatGameLogText(state: Pick<GameState, 'players' | 'log'>): string {
  const p1 = state.players.player1.name;
  const p2 = state.players.player2.name;
  const lines = state.log;
  const header = `Core Forge Battle Log — ${p1} vs ${p2} (${lines.length} ${
    lines.length === 1 ? 'entry' : 'entries'
  })`;
  if (lines.length === 0) return header;
  return [header, ...lines.map((line, i) => `${i + 1}. ${line}`)].join('\n');
}

/**
 * Formats a replay's complete, condensed, chronological match breakdown including
 * starting setup (deck lists, Leaders, Core Health, first player), every turn/step,
 * combat & passive details, Core Health changes, end-of-turn board snapshots, and
 * final Core Health + winning hit.
 */
export function formatReplayStepsText(
  replay: Pick<CoreForgeReplay, 'setup' | 'summary'>,
  steps: readonly ReplayStep[]
): string {
  const p1Name = replay.setup.player1Name;
  const p2Name = replay.setup.player2Name;
  const p1Leader = replay.summary.player1LeaderId ?? replay.setup.player1Deck.leaderId;
  const p2Leader = replay.summary.player2LeaderId ?? replay.setup.player2Deck.leaderId;
  const firstPlayerName =
    replay.setup.startingPlayerId === 'player1' ? p1Name : p2Name;

  const out: string[] = [
    '=== CORE FORGE MATCH LOG ===',
    `Players: ${p1Name}${p1Leader ? ` (Leader: ${cardName(p1Leader)})` : ''} vs ${p2Name}${
      p2Leader ? ` (Leader: ${cardName(p2Leader)})` : ''
    }`,
    `Starting Core Health: 20 / 20 · First Turn: ${firstPlayerName}`,
    `${p1Name} Deck — ${formatDeckList(replay.setup.player1Deck)}`,
    `${p2Name} Deck — ${formatDeckList(replay.setup.player2Deck)}`,
  ];

  let lastTurnKey = '';
  let lastSnapshotTurn = -1;

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.index === 0) continue; // Match setup is already formatted in the header

    const prev = i > 0 ? steps[i - 1] : null;
    const isTurnEndTransition = Boolean(prev && s.turnNumber > prev.turnNumber);
    const stepTurn = prev ? prev.turnNumber : s.turnNumber;
    const stepActiveId = prev ? prev.state.activePlayerId : s.state.activePlayerId;
    const stepActiveName = s.state.players[stepActiveId]?.name ?? stepActiveId;
    const turnKey = `${stepTurn}:${stepActiveId}`;

    if (turnKey !== lastTurnKey) {
      out.push('');
      out.push(`--- Turn ${stepTurn} · ${stepActiveName} ---`);
      lastTurnKey = turnKey;
    }

    const phaseLabel =
      s.phaseLabel ?? (prev ? formatPhaseShort(prev.phase) : formatPhaseShort(s.phase));
    const details = s.details && s.details.length > 0 ? s.details : [s.summary];

    if (details.length === 1) {
      out.push(`#${s.index} [T${stepTurn} ${phaseLabel}] ${details[0]}`);
    } else {
      out.push(`#${s.index} [T${stepTurn} ${phaseLabel}] ${details[0]}`);
      for (const extra of details.slice(1)) {
        out.push(`  • ${extra}`);
      }
    }

    // Emit end-of-turn board snapshot right after End-step cleanup finishes (before next turn SETUP)
    if (isTurnEndTransition && prev && lastSnapshotTurn !== prev.turnNumber && !s.state.winnerId) {
      out.push(`  ${formatBoardSnapshot(s.state, `End of T${prev.turnNumber}`)}`);
      lastSnapshotTurn = prev.turnNumber;
    }
  }

  // Final board snapshot & result summary
  const lastStep = steps[steps.length - 1];
  if (lastStep) {
    const finalState = lastStep.state;
    if (lastSnapshotTurn !== finalState.turnNumber) {
      out.push(`  ${formatBoardSnapshot(finalState, `End of T${finalState.turnNumber}`)}`);
    }
    const p1Final = finalState.players.player1;
    const p2Final = finalState.players.player2;
    const winnerName = finalState.winnerId
      ? finalState.players[finalState.winnerId].name
      : 'None';
    const winningHit =
      lastStep.details && lastStep.details.length > 0
        ? lastStep.details.find((d) => /Core damage|forfeited|0 cards remaining/i.test(d)) ??
          lastStep.details[0]
        : lastStep.summary;

    out.push('');
    out.push('=== RESULT ===');
    out.push(
      `Winner: ${winnerName} (Turn ${finalState.turnNumber})${
        winningHit ? ` · Winning Hit: ${winningHit}` : ''
      }`
    );
    out.push(
      `Final Core Health: ${p1Final.name} ${p1Final.coreHealth}/20 · ${p2Final.name} ${p2Final.coreHealth}/20`
    );
  }

  return out.join('\n');
}
