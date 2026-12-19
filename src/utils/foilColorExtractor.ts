export interface CardFoilPalette {
  /** Primary vibrant artwork color as "R, G, B" */
  c1: string;
  /** Secondary harmonious/contrasting artwork color as "R, G, B" */
  c2: string;
  /** Tertiary highlight artwork color as "R, G, B" */
  c3: string;
}

const paletteCache = new Map<string, CardFoilPalette>();
const inFlightCache = new Map<string, Promise<CardFoilPalette | null>>();

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) return [0, 0, l];

  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / delta + (gn < bn ? 6 : 0)) / 6;
  } else if (max === gn) {
    h = ((bn - rn) / delta + 2) / 6;
  } else {
    h = ((rn - gn) / delta + 4) / 6;
  }
  return [h * 360, s, l];
}

function hslToRgbTriplet(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const lig = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    [r, g, b] = [c, x, 0];
  } else if (hue < 120) {
    [r, g, b] = [x, c, 0];
  } else if (hue < 180) {
    [r, g, b] = [0, c, x];
  } else if (hue < 240) {
    [r, g, b] = [0, x, c];
  } else if (hue < 300) {
    [r, g, b] = [x, 0, c];
  } else {
    [r, g, b] = [c, 0, x];
  }

  return `${Math.round((r + m) * 255)}, ${Math.round((g + m) * 255)}, ${Math.round((b + m) * 255)}`;
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

interface HueBucket {
  score: number;
  sumSin: number;
  sumCos: number;
  sumS: number;
  sumL: number;
  count: number;
}

function extractFromImageElement(img: HTMLImageElement): CardFoilPalette | null {
  try {
    const sampleW = 48;
    const sampleH = 67;
    const canvas = document.createElement('canvas');
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, sampleW, sampleH);

    // Sample primarily from the central artwork window to avoid dark navy title
    // headers and parchment text boxes skewing standard card palettes.
    const x0 = Math.floor(sampleW * 0.16);
    const x1 = Math.ceil(sampleW * 0.84);
    const y0 = Math.floor(sampleH * 0.15);
    const y1 = Math.ceil(sampleH * 0.52);
    const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;

    const numBuckets = 12;
    const buckets: HueBucket[] = Array.from({ length: numBuckets }, () => ({
      score: 0,
      sumSin: 0,
      sumCos: 0,
      sumS: 0,
      sumL: 0,
      count: 0,
    }));

    let totalPixels = 0;
    let totalVibrantScore = 0;
    let fallbackR = 0;
    let fallbackG = 0;
    let fallbackB = 0;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 180) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      fallbackR += r;
      fallbackG += g;
      fallbackB += b;
      totalPixels += 1;

      const [h, s, l] = rgbToHsl(r, g, b);
      // Ignore crushed blacks, blown-out whites, and flat greys for dominant hue voting
      if (l < 0.08 || l > 0.93 || s < 0.15) continue;

      const vibrancy = s * s * Math.max(0.15, 1 - Math.abs(l - 0.52) * 1.45);
      const bucketIdx = Math.floor(((h % 360) + 360) % 360 / (360 / numBuckets)) % numBuckets;
      const bucket = buckets[bucketIdx];
      const rad = (h * Math.PI) / 180;
      bucket.score += vibrancy;
      bucket.sumSin += Math.sin(rad) * vibrancy;
      bucket.sumCos += Math.cos(rad) * vibrancy;
      bucket.sumS += s * vibrancy;
      bucket.sumL += l * vibrancy;
      bucket.count += 1;
      totalVibrantScore += vibrancy;
    }

    if (totalPixels === 0) return null;

    // Sort buckets by vibrancy score descending
    const ranked = buckets
      .filter((b) => b.count > 0 && b.score > 0)
      .sort((a, b) => b.score - a.score);

    // Nearly monochrome / greyscale artwork: subtle cool/warm platinum foil
    if (ranked.length === 0 || totalVibrantScore / totalPixels < 0.025) {
      const avgR = fallbackR / totalPixels;
      const avgG = fallbackG / totalPixels;
      const avgB = fallbackB / totalPixels;
      const [h, s] = rgbToHsl(avgR, avgG, avgB);
      const tintSat = Math.min(0.24, Math.max(0.08, s));
      return {
        c1: hslToRgbTriplet(h, tintSat, 0.78),
        c2: hslToRgbTriplet(h + 30, tintSat * 0.85, 0.66),
        c3: hslToRgbTriplet(h - 25, tintSat * 0.75, 0.86),
      };
    }

    const bucketToHsl = (b: HueBucket): [number, number, number] => {
      const h = ((Math.atan2(b.sumSin, b.sumCos) * 180) / Math.PI + 360) % 360;
      const s = b.sumS / b.score;
      const l = b.sumL / b.score;
      return [h, s, l];
    };

    const primary = ranked[0];
    const [pH, pS, pL] = bucketToHsl(primary);
    const primarySat = clamp(pS * 1.18, 0.62, 0.96);
    const primaryLig = clamp(pL * 0.55 + 0.34, 0.58, 0.76);

    // Find a distinct secondary hue at least 40° away with meaningful weight
    const secondary = ranked.find(
      (b, idx) =>
        idx > 0 &&
        b.score >= primary.score * 0.16 &&
        hueDistance(bucketToHsl(b)[0], pH) >= 40
    );

    let sH = pH + 38;
    let sS = clamp(primarySat * 0.92, 0.56, 0.94);
    let sL = clamp(primaryLig + 0.05, 0.62, 0.8);
    if (secondary) {
      const [rawH, rawS, rawL] = bucketToHsl(secondary);
      sH = rawH;
      sS = clamp(rawS * 1.18, 0.6, 0.96);
      sL = clamp(rawL * 0.55 + 0.34, 0.58, 0.76);
    }

    // Find a tertiary hue distinct from both primary and secondary, else analogous highlight
    const tertiary = ranked.find(
      (b, idx) =>
        idx > 0 &&
        b !== secondary &&
        b.score >= primary.score * 0.12 &&
        hueDistance(bucketToHsl(b)[0], pH) >= 35 &&
        hueDistance(bucketToHsl(b)[0], sH) >= 35
    );

    let tH = pH - 36;
    let tS = clamp(primarySat * 0.86, 0.52, 0.9);
    let tL = clamp(primaryLig + 0.12, 0.68, 0.86);
    if (tertiary) {
      const [rawH, rawS, rawL] = bucketToHsl(tertiary);
      tH = rawH;
      tS = clamp(rawS * 1.12, 0.56, 0.94);
      tL = clamp(rawL * 0.5 + 0.38, 0.62, 0.82);
    }

    return {
      c1: hslToRgbTriplet(pH, primarySat, primaryLig),
      c2: hslToRgbTriplet(sH, sS, sL),
      c3: hslToRgbTriplet(tH, tS, tL),
    };
  } catch {
    return null;
  }
}

export function getCachedFoilPalette(imageSrc: string): CardFoilPalette | null {
  return paletteCache.get(imageSrc) ?? null;
}

export function extractFoilPaletteFromImg(
  imageSrc: string,
  imgEl: HTMLImageElement
): CardFoilPalette | null {
  const existing = paletteCache.get(imageSrc);
  if (existing) return existing;
  if (!imgEl.complete || imgEl.naturalWidth === 0) return null;
  const palette = extractFromImageElement(imgEl);
  if (palette) {
    paletteCache.set(imageSrc, palette);
  }
  return palette;
}

export function loadFoilPalette(imageSrc: string): Promise<CardFoilPalette | null> {
  const existing = paletteCache.get(imageSrc);
  if (existing) return Promise.resolve(existing);

  const pending = inFlightCache.get(imageSrc);
  if (pending) return pending;

  const promise = new Promise<CardFoilPalette | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const palette = extractFromImageElement(img);
      if (palette) {
        paletteCache.set(imageSrc, palette);
      }
      inFlightCache.delete(imageSrc);
      resolve(palette);
    };
    img.onerror = () => {
      inFlightCache.delete(imageSrc);
      resolve(null);
    };
    img.src = imageSrc;
  });

  inFlightCache.set(imageSrc, promise);
  return promise;
}
