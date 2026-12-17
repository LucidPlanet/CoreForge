import { getCardById, isCharacterCard } from '@/src/data/cardCatalog';
import { CLASS_ICON_IMAGE_MAP, getCardImageUrl } from '@/src/data/cardImages';
import { validateDeck } from '@/src/engine/deckValidation';
import { CardDefinition, CardId, CardType, Deck, DeckValidationResult, SeriesName } from '@/src/engine/types';

export const CORE_LOGO_URL = '/assets/aistudio/CoreLogo_0dad5085.webp';

export interface DeckExportGridItem {
  card: CardDefinition;
  quantity: number;
  isLeader: boolean;
}

export interface DeckExportMetrics {
  deckName: string;
  leader: CardDefinition | null;
  validation: DeckValidationResult;
  sortedItems: DeckExportGridItem[];
  averageCost: number | null;
  averageCostLabel: string;
  costBuckets: { label: string; count: number }[];
  seriesBreakdown: { series: SeriesName; count: number }[];
}

const TYPE_SORT_ORDER: Record<CardType, number> = {
  'Core Character': 0,
  'Character Form': 1,
  'Action Card': 2,
  'Reaction Card': 3,
  Energy: 4,
  Health: 5,
};

export function computeDeckExportMetrics(deck: Deck): DeckExportMetrics {
  const deckName = deck.name.trim() || 'Untitled Deck';
  const leader = deck.leaderId ? getCardById(deck.leaderId) ?? null : null;
  const validation = validateDeck(deck);

  const items: DeckExportGridItem[] = [];
  let costSum = 0;
  let costCount = 0;

  const bucketCounts = {
    '0-1': 0,
    '2': 0,
    '3': 0,
    '4': 0,
    '5+': 0,
    X: 0,
  };

  const seriesMap = new Map<SeriesName, number>();

  for (const entry of deck.entries) {
    if (entry.quantity <= 0) continue;
    const card = getCardById(entry.cardId);
    if (!card) continue;

    items.push({
      card,
      quantity: entry.quantity,
      isLeader: Boolean(deck.leaderId && card.id === deck.leaderId),
    });

    if (card.cost === null) {
      bucketCounts.X += entry.quantity;
    } else {
      costSum += card.cost * entry.quantity;
      costCount += entry.quantity;
      if (card.cost <= 1) bucketCounts['0-1'] += entry.quantity;
      else if (card.cost === 2) bucketCounts['2'] += entry.quantity;
      else if (card.cost === 3) bucketCounts['3'] += entry.quantity;
      else if (card.cost === 4) bucketCounts['4'] += entry.quantity;
      else bucketCounts['5+'] += entry.quantity;
    }

    seriesMap.set(card.series, (seriesMap.get(card.series) ?? 0) + entry.quantity);
  }

  items.sort((a, b) => {
    if (a.isLeader !== b.isLeader) return a.isLeader ? -1 : 1;
    const typeDiff = TYPE_SORT_ORDER[a.card.type] - TYPE_SORT_ORDER[b.card.type];
    if (typeDiff !== 0) return typeDiff;
    const costA = a.card.cost === null ? Number.MAX_SAFE_INTEGER : a.card.cost;
    const costB = b.card.cost === null ? Number.MAX_SAFE_INTEGER : b.card.cost;
    if (costA !== costB) return costA - costB;
    return a.card.id.localeCompare(b.card.id);
  });

  const averageCost = costCount > 0 ? costSum / costCount : null;
  const averageCostLabel = averageCost !== null ? averageCost.toFixed(1) : '—';

  const costBuckets = [
    { label: '0-1', count: bucketCounts['0-1'] },
    { label: '2', count: bucketCounts['2'] },
    { label: '3', count: bucketCounts['3'] },
    { label: '4', count: bucketCounts['4'] },
    { label: '5+', count: bucketCounts['5+'] },
    { label: 'X', count: bucketCounts.X },
  ];

  const seriesBreakdown = Array.from(seriesMap.entries())
    .map(([series, count]) => ({ series, count }))
    .sort((a, b) => b.count - a.count || a.series.localeCompare(b.series));

  return {
    deckName,
    leader,
    validation,
    sortedItems: items,
    averageCost,
    averageCostLabel,
    costBuckets,
    seriesBreakdown,
  };
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitTextEllipsis(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function drawFallbackCardTile(
  ctx: CanvasRenderingContext2D,
  card: CardDefinition,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const bgMap: Record<CardType, [string, string]> = {
    'Core Character': ['#123850', '#072030'],
    'Character Form': ['#174a66', '#0a293d'],
    'Action Card': ['#4a2e1a', '#24150c'],
    'Reaction Card': ['#4d1c38', '#270c1b'],
    Energy: ['#134252', '#07202b'],
    Health: ['#144d38', '#08261c'],
  };
  const [topCol, botCol] = bgMap[card.type];
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, topCol);
  grad.addColorStop(1, botCol);
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  ctx.fillStyle = '#041520';
  ctx.fillRect(x + 10, y + 12, w - 20, 30);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 14px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(fitTextEllipsis(ctx, card.name, w - 32), x + 16, y + 27);

  ctx.fillStyle = '#7dd3fc';
  ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(card.type, x + 14, y + 60);
  ctx.fillText(card.series, x + 14, y + 80);

  if (isCharacterCard(card)) {
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.fillText(`PWR ${card.power ?? 0} / DEF ${card.defense ?? 0}`, x + 14, y + h - 46);
  }
}

export interface RenderedDeckGridImage {
  dataUrl: string;
  blob: Blob;
  width: number;
  height: number;
}

export async function renderDecklistGridImage(options: {
  deck: Deck;
  playerName?: string;
  altArtCards?: Record<CardId, boolean>;
}): Promise<RenderedDeckGridImage> {
  const { deck, playerName = '', altArtCards = {} } = options;
  const metrics = computeDeckExportMetrics(deck);

  try {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
  } catch {
    // Ignore font readiness issues in restricted contexts
  }

  // Preload Core logo, leader icon, leader image, and all unique deck card images
  const uniqueAssetUrls = new Set<string>([CORE_LOGO_URL]);
  if (metrics.leader) {
    uniqueAssetUrls.add(
      getCardImageUrl(metrics.leader.id, Boolean(altArtCards[metrics.leader.id]))
    );
    if (metrics.leader.class && CLASS_ICON_IMAGE_MAP[metrics.leader.class]) {
      uniqueAssetUrls.add(CLASS_ICON_IMAGE_MAP[metrics.leader.class]);
    }
  }
  for (const item of metrics.sortedItems) {
    uniqueAssetUrls.add(getCardImageUrl(item.card.id, Boolean(altArtCards[item.card.id])));
  }

  const assetEntries = await Promise.all(
    Array.from(uniqueAssetUrls).map(async (url) => [url, await loadImageSafe(url)] as const)
  );
  const imageMap = new Map<string, HTMLImageElement | null>(assetEntries);

  // Canvas layout math
  const W = 1600;
  const PAD = 48;
  const CONTENT_W = W - PAD * 2; // 1504
  const HEADER_Y = 38;
  const HEADER_H = 212;
  const GRID_TOP = HEADER_Y + HEADER_H + 26;

  const totalItems = metrics.sortedItems.length;
  const COLS = totalItems > 0 && totalItems <= 10 ? 5 : 6;
  const COL_GAP = 22;
  const CARD_W = Math.floor((CONTENT_W - COL_GAP * (COLS - 1)) / COLS);
  const CARD_H = Math.round(CARD_W * (7 / 5));
  const LABEL_H = 34;
  const TILE_H = CARD_H + LABEL_H;
  const ROW_GAP = 18;
  const rows = Math.max(1, Math.ceil(totalItems / COLS));
  const gridHeight =
    totalItems === 0 ? 220 : rows * TILE_H + Math.max(0, rows - 1) * ROW_GAP;

  const FOOTER_TOP = GRID_TOP + gridHeight + 24;
  const FOOTER_H = 92;
  const H = FOOTER_TOP + FOOTER_H + 36;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas rendering context is unavailable.');
  }

  // Background canvas + subtle atmospheric glow
  ctx.fillStyle = '#041520';
  ctx.fillRect(0, 0, W, H);

  const glowGrad = ctx.createRadialGradient(260, 80, 20, 260, 80, 780);
  glowGrad.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
  glowGrad.addColorStop(0.55, 'rgba(12, 48, 72, 0.25)');
  glowGrad.addColorStop(1, 'rgba(4, 21, 32, 0)');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, W, H);

  // Header panel
  drawRoundedRectPath(ctx, PAD, HEADER_Y, CONTENT_W, HEADER_H, 18);
  const headerGrad = ctx.createLinearGradient(PAD, HEADER_Y, PAD + CONTENT_W, HEADER_Y + HEADER_H);
  headerGrad.addColorStop(0, '#082538');
  headerGrad.addColorStop(1, '#061c2b');
  ctx.fillStyle = headerGrad;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#1b4965';
  ctx.stroke();

  // Top-left Core Logo + Kicker
  const logoImg = imageMap.get(CORE_LOGO_URL) ?? null;
  let afterLogoX = PAD + 28;
  if (logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0) {
    const logoH = 58;
    const logoW = Math.round((logoImg.naturalWidth / logoImg.naturalHeight) * logoH);
    ctx.drawImage(logoImg, PAD + 28, HEADER_Y + 22, logoW, logoH);
    afterLogoX = PAD + 28 + logoW + 18;
  } else {
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 34px "Firlest", "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText('CORE', PAD + 28, HEADER_Y + 28);
    afterLogoX = PAD + 148;
  }

  // Subtle vertical divider & Forge Decklist label beside Core Logo
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(afterLogoX, HEADER_Y + 26);
  ctx.lineTo(afterLogoX, HEADER_Y + 74);
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 13px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('CORE FORGE · DECK PROFILE', afterLogoX + 16, HEADER_Y + 32);

  ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
  ctx.font = '500 13px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    metrics.validation.isValid ? 'Tournament Legal 30-Card Build' : 'Work-in-Progress Decklist',
    afterLogoX + 16,
    HEADER_Y + 54
  );

  // Deck Name
  const leftMaxW = 680;
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 38px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(fitTextEllipsis(ctx, metrics.deckName, leftMaxW), PAD + 28, HEADER_Y + 100);

  // Player Name + Leader summary row
  const displayPlayerName = playerName.trim() || 'Guest';
  let metaCursorX = PAD + 28;
  const metaY = HEADER_Y + 156;

  // Player Name block
  ctx.fillStyle = 'rgba(125, 211, 252, 0.72)';
  ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('Player:', metaCursorX, metaY + 12);
  metaCursorX += ctx.measureText('Player: ').width;

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 16px "Plus Jakarta Sans", system-ui, sans-serif';
  const clampedPlayer = fitTextEllipsis(ctx, displayPlayerName, 200);
  ctx.fillText(clampedPlayer, metaCursorX, metaY + 12);
  metaCursorX += ctx.measureText(clampedPlayer).width + 14;

  // Separator dot
  ctx.fillStyle = 'rgba(125, 211, 252, 0.45)';
  ctx.fillText('·', metaCursorX, metaY + 12);
  metaCursorX += 16;

  // Leader label + optional class icon
  ctx.fillStyle = 'rgba(125, 211, 252, 0.72)';
  ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Leader:', metaCursorX, metaY + 12);
  metaCursorX += ctx.measureText('Leader: ').width;

  if (metrics.leader?.class && CLASS_ICON_IMAGE_MAP[metrics.leader.class]) {
    const classImg = imageMap.get(CLASS_ICON_IMAGE_MAP[metrics.leader.class]) ?? null;
    if (classImg) {
      ctx.drawImage(classImg, metaCursorX, metaY + 2, 20, 20);
      metaCursorX += 26;
    }
  }

  ctx.fillStyle = '#bae6fd';
  ctx.font = '700 16px "Plus Jakarta Sans", system-ui, sans-serif';
  const leaderLabel = metrics.leader
    ? `${metrics.leader.name} (${metrics.leader.series})`
    : 'No Leader Selected';
  ctx.fillText(
    fitTextEllipsis(ctx, leaderLabel, PAD + 28 + leftMaxW - metaCursorX + 40),
    metaCursorX,
    metaY + 12
  );

  // Right Leader Spotlight Card inside Header
  const leaderCardW = 114;
  const leaderCardH = Math.round(leaderCardW * (7 / 5)); // 160
  const leaderCardX = PAD + CONTENT_W - 24 - leaderCardW;
  const leaderCardY = HEADER_Y + Math.round((HEADER_H - leaderCardH) / 2);

  if (metrics.leader) {
    const leaderSrc = getCardImageUrl(
      metrics.leader.id,
      Boolean(altArtCards[metrics.leader.id])
    );
    const leaderImg = imageMap.get(leaderSrc) ?? null;

    ctx.save();
    drawRoundedRectPath(ctx, leaderCardX, leaderCardY, leaderCardW, leaderCardH, 10);
    ctx.clip();
    if (leaderImg) {
      ctx.drawImage(leaderImg, leaderCardX, leaderCardY, leaderCardW, leaderCardH);
    } else {
      drawFallbackCardTile(ctx, metrics.leader, leaderCardX, leaderCardY, leaderCardW, leaderCardH);
    }
    ctx.restore();

    drawRoundedRectPath(ctx, leaderCardX, leaderCardY, leaderCardW, leaderCardH, 10);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#38bdf8';
    ctx.stroke();

    // Small LEADER pill top-center of leader spotlight
    drawRoundedRectPath(ctx, leaderCardX + 18, leaderCardY - 9, leaderCardW - 36, 18, 6);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.fillStyle = '#041520';
    ctx.font = '800 10px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LEADER', leaderCardX + leaderCardW / 2, leaderCardY);
    ctx.textAlign = 'left';
  }

  // Brief Stats Grid (2 rows × 3 columns) between center copy and Leader thumbnail
  const statsGridRight = metrics.leader ? leaderCardX - 24 : PAD + CONTENT_W - 24;
  const statW = 166;
  const statH = 74;
  const statGapX = 12;
  const statGapY = 12;
  const statsGridLeft = statsGridRight - (statW * 3 + statGapX * 2);
  const statsGridTop = HEADER_Y + Math.round((HEADER_H - (statH * 2 + statGapY)) / 2);

  const briefStats: {
    label: string;
    value: string;
    sub: string;
    accent?: string;
  }[] = [
    {
      label: 'TOTAL CARDS',
      value: `${metrics.validation.totalCards}/30`,
      sub: metrics.validation.isValid ? 'Legal Deck' : 'Incomplete / Invalid',
      accent: metrics.validation.isValid ? '#34d399' : '#fbbf24',
    },
    {
      label: 'CHARACTERS',
      value: `${metrics.validation.characterCount}`,
      sub: `${Math.round((metrics.validation.characterCount / Math.max(1, metrics.validation.totalCards)) * 100)}% of deck`,
      accent: '#7dd3fc',
    },
    {
      label: 'ACTION / REACT',
      value: `${metrics.validation.actionCount} / ${metrics.validation.reactionCount}`,
      sub: `${metrics.validation.actionCount + metrics.validation.reactionCount} non-character`,
      accent: '#f8fafc',
    },
    {
      label: 'AVG COST',
      value: metrics.averageCostLabel,
      sub: 'Core Energy',
      accent: '#38bdf8',
    },
    {
      label: 'OFF-SERIES A/R',
      value: `${metrics.validation.offSeriesActionReactionCount}/${metrics.validation.maxOffSeriesActionReaction}`,
      sub: 'Max 8 allowed',
      accent:
        metrics.validation.offSeriesActionReactionCount >
        metrics.validation.maxOffSeriesActionReaction
          ? '#fb7185'
          : '#e2e8f0',
    },
    {
      label: 'UNIQUE CARDS',
      value: `${metrics.sortedItems.length}`,
      sub: metrics.leader?.class ?? 'Mixed',
      accent: '#e2e8f0',
    },
  ];

  briefStats.forEach((stat, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const sx = statsGridLeft + col * (statW + statGapX);
    const sy = statsGridTop + row * (statH + statGapY);

    drawRoundedRectPath(ctx, sx, sy, statW, statH, 10);
    ctx.fillStyle = '#041520';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#14394f';
    ctx.stroke();

    ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
    ctx.font = '700 10px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(stat.label, sx + 12, sy + 10);

    ctx.fillStyle = stat.accent ?? '#ffffff';
    ctx.font = '800 22px "JetBrains Mono", monospace';
    ctx.fillText(stat.value, sx + 12, sy + 26);

    ctx.fillStyle = 'rgba(186, 230, 253, 0.58)';
    ctx.font = '500 10px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(fitTextEllipsis(ctx, stat.sub, statW - 24), sx + 12, sy + 54);
  });

  // Card Grid
  if (totalItems === 0) {
    drawRoundedRectPath(ctx, PAD, GRID_TOP, CONTENT_W, gridHeight, 16);
    ctx.fillStyle = '#072030';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#14394f';
    ctx.stroke();

    ctx.fillStyle = 'rgba(186, 230, 253, 0.75)';
    ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('No cards in this deck yet.', W / 2, GRID_TOP + gridHeight / 2);
    ctx.textAlign = 'left';
  } else {
    metrics.sortedItems.forEach((item, idx) => {
      const col = idx % COLS;
      const row = Math.floor(idx / COLS);
      const x = PAD + col * (CARD_W + COL_GAP);
      const y = GRID_TOP + row * (TILE_H + ROW_GAP);

      // Soft elevation shadow behind card
      ctx.save();
      ctx.shadowColor = 'rgba(2, 10, 18, 0.6)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 6;
      drawRoundedRectPath(ctx, x, y, CARD_W, CARD_H, 12);
      ctx.fillStyle = '#072030';
      ctx.fill();
      ctx.restore();

      // Clipped card artwork
      const cardUrl = getCardImageUrl(item.card.id, Boolean(altArtCards[item.card.id]));
      const cardImg = imageMap.get(cardUrl) ?? null;

      ctx.save();
      drawRoundedRectPath(ctx, x, y, CARD_W, CARD_H, 12);
      ctx.clip();
      if (cardImg) {
        ctx.drawImage(cardImg, x, y, CARD_W, CARD_H);
      } else {
        drawFallbackCardTile(ctx, item.card, x, y, CARD_W, CARD_H);
      }
      ctx.restore();

      // Card border
      drawRoundedRectPath(ctx, x, y, CARD_W, CARD_H, 12);
      ctx.lineWidth = item.isLeader ? 2.5 : 1.25;
      ctx.strokeStyle = item.isLeader ? '#38bdf8' : 'rgba(56, 189, 248, 0.28)';
      ctx.stroke();

      // Leader indicator tag (top-left)
      if (item.isLeader) {
        drawRoundedRectPath(ctx, x + 8, y + 8, 72, 22, 6);
        ctx.fillStyle = 'rgba(4, 21, 32, 0.92)';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#38bdf8';
        ctx.stroke();

        ctx.fillStyle = '#7dd3fc';
        ctx.font = '800 11px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('LEADER', x + 44, y + 19);
        ctx.textAlign = 'left';
      }

      // Quantity Badge (bottom-right)
      const qtyLabel = `×${item.quantity}`;
      const badgeW = 54;
      const badgeH = 34;
      const bx = x + CARD_W - badgeW - 8;
      const by = y + CARD_H - badgeH - 8;

      drawRoundedRectPath(ctx, bx, by, badgeW, badgeH, 9);
      ctx.fillStyle = 'rgba(4, 21, 32, 0.94)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#38bdf8';
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 19px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(qtyLabel, bx + badgeW / 2, by + badgeH / 2 + 1);
      ctx.textAlign = 'left';

      // Caption row below card
      const capY = y + CARD_H + 17;
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.textBaseline = 'middle';
      const idTag = `#${item.card.id}`;
      ctx.fillText(idTag, x + 2, capY);
      const idWidth = ctx.measureText(idTag).width + 8;

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 13px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(
        fitTextEllipsis(ctx, item.card.name, CARD_W - idWidth - 4),
        x + 2 + idWidth,
        capY
      );
    });
  }

  // Footer Summary Bar: Energy Cost Curve + Series Breakdown
  drawRoundedRectPath(ctx, PAD, FOOTER_TOP, CONTENT_W, FOOTER_H, 16);
  ctx.fillStyle = '#072030';
  ctx.fill();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = '#14394f';
  ctx.stroke();

  // Left: Energy Cost Curve
  ctx.fillStyle = 'rgba(125, 211, 252, 0.78)';
  ctx.font = '700 11px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('ENERGY CURVE', PAD + 24, FOOTER_TOP + 22);

  const maxBucket = Math.max(1, ...metrics.costBuckets.map((b) => b.count));
  const barAreaX = PAD + 24;
  const barBaseY = FOOTER_TOP + 68;
  const maxBarH = 26;
  const barW = 46;
  const barGap = 10;

  metrics.costBuckets.forEach((bucket, idx) => {
    const bx = barAreaX + idx * (barW + barGap);
    const barH = bucket.count > 0 ? Math.max(5, Math.round((bucket.count / maxBucket) * maxBarH)) : 3;

    // Bar track
    drawRoundedRectPath(ctx, bx, barBaseY - maxBarH, barW, maxBarH, 4);
    ctx.fillStyle = '#041520';
    ctx.fill();

    // Active bar
    drawRoundedRectPath(ctx, bx, barBaseY - barH, barW, barH, 4);
    ctx.fillStyle = bucket.count > 0 ? '#38bdf8' : 'rgba(56, 189, 248, 0.16)';
    ctx.fill();

    // Label below + count inside/above
    ctx.fillStyle = bucket.count > 0 ? '#f8fafc' : 'rgba(148, 163, 184, 0.55)';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${bucket.label}:${bucket.count}`, bx + barW / 2, FOOTER_TOP + 80);
    ctx.textAlign = 'left';
  });

  // Right: Series Distribution & Export Stamp
  const rightSectionX = PAD + 410;
  const rightAvailW = PAD + CONTENT_W - 24 - rightSectionX;

  ctx.fillStyle = 'rgba(125, 211, 252, 0.78)';
  ctx.font = '700 11px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('SERIES MIX', rightSectionX, FOOTER_TOP + 28);

  const seriesSummary =
    metrics.seriesBreakdown.length > 0
      ? metrics.seriesBreakdown.map((s) => `${s.series} (${s.count})`).join('  ·  ')
      : 'No cards in deck';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 14px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    fitTextEllipsis(ctx, seriesSummary, rightAvailW - 240),
    rightSectionX,
    FOOTER_TOP + 54
  );

  const dateStr = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  ctx.fillStyle = 'rgba(186, 230, 253, 0.6)';
  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`Core Forge · ${dateStr}`, PAD + CONTENT_W - 24, FOOTER_TOP + 46);
  ctx.textAlign = 'left';

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error('Failed to encode decklist PNG image.'));
    }, 'image/png');
  });

  return { dataUrl, blob, width: W, height: H };
}

export function downloadDecklistImage(blob: Blob, deckName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = (deckName || 'core-deck')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-');
  link.href = url;
  link.download = `${safeName || 'core-deck'}-decklist.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
