import { ALL_CARDS, getCardById, isCharacterCard } from '@/src/data/cardCatalog';
import { CardDefinition, CardId, Deck, DeckEntry } from '@/src/engine/types';

export interface ParsedDeckImport {
  name: string | null;
  leaderId: CardId | null;
  entries: DeckEntry[];
  warnings: string[];
}

export function exportDeckAsText(deck: Deck): string {
  const lines: string[] = [];
  lines.push(`# Core Forge Deck`);
  if (deck.name.trim()) {
    lines.push(`Name: ${deck.name.trim()}`);
  }

  const leader = deck.leaderId ? getCardById(deck.leaderId) : undefined;
  if (leader) {
    lines.push(`Leader: ${leader.id} ${leader.name}`);
  } else {
    lines.push(`Leader: None`);
  }

  lines.push('');

  const sorted = [...deck.entries]
    .filter((e) => e.quantity > 0)
    .sort((a, b) => a.cardId.localeCompare(b.cardId));

  for (const entry of sorted) {
    const card = getCardById(entry.cardId);
    if (card) {
      lines.push(`${entry.quantity}x ${card.id} ${card.name}`);
    } else {
      lines.push(`${entry.quantity}x ${entry.cardId}`);
    }
  }

  return lines.join('\n');
}

function resolveCardToken(token: string): CardDefinition | undefined {
  const trimmed = token.trim();
  if (!trimmed) return undefined;

  // Match leading card ID like "033", "033-Ozpin", "033 Ozpin", or "33 Ozpin"
  const idMatch = trimmed.match(/^(\d{1,3})(?:[-\s]+(.*))?$/);
  if (idMatch) {
    const padded = idMatch[1].padStart(3, '0');
    const byId = getCardById(padded);
    if (byId) return byId;
  }

  // Fallback: exact case-insensitive name match (plus legacy name aliases)
  const normalized = trimmed.toLowerCase();
  const aliasId = normalized === 'light yagami and ryuk' ? '025' : undefined;
  if (aliasId) return getCardById(aliasId);
  return ALL_CARDS.find((c) => c.name.toLowerCase() === normalized);
}

export function importDeckFromText(rawText: string): ParsedDeckImport {
  const lines = rawText.split(/\r?\n/);
  let name: string | null = null;
  let leaderId: CardId | null = null;
  const counts = new Map<CardId, number>();
  const warnings: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const raw = lines[i].trim();
    if (!raw) continue;

    if (raw.startsWith('#') || raw.startsWith('//')) {
      const commentBody = raw.replace(/^(#|\/\/)\s*/, '');
      const nameComment = commentBody.match(/^name:\s*(.+)$/i);
      if (nameComment) {
        name = nameComment[1].trim();
      }
      continue;
    }

    const nameMatch = raw.match(/^name:\s*(.+)$/i);
    if (nameMatch) {
      name = nameMatch[1].trim();
      continue;
    }

    const leaderMatch = raw.match(/^leader:\s*(.+)$/i);
    if (leaderMatch) {
      const target = leaderMatch[1].trim();
      if (target.toLowerCase() === 'none') {
        leaderId = null;
        continue;
      }
      const card = resolveCardToken(target);
      if (card && isCharacterCard(card)) {
        leaderId = card.id;
      } else {
        warnings.push(`Line ${lineNumber}: Could not find character leader "${target}".`);
      }
      continue;
    }

    // Match quantity + card token, e.g. "2x 033 Ozpin", "2 033-Ozpin", "2x Ozpin", "033 Ozpin"
    const qtyMatch = raw.match(/^(\d+)\s*[x×]?\s+(.+)$/i);
    let qty = 1;
    let cardToken = raw;

    if (qtyMatch) {
      const maybeQty = Number.parseInt(qtyMatch[1], 10);
      // Distinguish "2 033 Ozpin" (qty 2) from "033 Ozpin" (card ID 033, qty 1)
      const isThreeDigitIdOnly = qtyMatch[1].length === 3 && getCardById(qtyMatch[1]) !== undefined;
      if (!isThreeDigitIdOnly && maybeQty > 0 && maybeQty <= 99) {
        qty = maybeQty;
        cardToken = qtyMatch[2].trim();
      }
    }

    const card = resolveCardToken(cardToken);
    if (!card) {
      warnings.push(`Line ${lineNumber}: Unrecognized card "${raw}".`);
      continue;
    }

    if (!card.deckBuildable) {
      warnings.push(`Line ${lineNumber}: "${card.name}" is a reference card and was skipped.`);
      continue;
    }

    counts.set(card.id, (counts.get(card.id) ?? 0) + qty);
  }

  const entries: DeckEntry[] = Array.from(counts.entries()).map(([cardId, quantity]) => ({
    cardId,
    quantity,
  }));

  return {
    name,
    leaderId,
    entries,
    warnings,
  };
}
