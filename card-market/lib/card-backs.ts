// Which game a card is from, told by the pattern on its BACK. Every Pokémon card back carries a Poké Ball in
// the middle, and there are only a handful of back designs, so "a Poké Ball back" is a strong, cheap sign that
// a card is a Pokémon card, before any text is read.
//
// What is known about the designs (collector guides: CardTrader "How to Recognize a Card", Cardgamer "Every
// Pokémon Card Back Design", PKM Hobby "Historical evolution of Pokémon card back", Bulbapedia "Pokémon
// playing cards"). The sources disagree on how different the Japanese back is from the international one, which
// is why those two are kept as separate entries:
//   1. International back, 1999 to now: a Poké Ball in a spinning blue vortex. English, European,
//      Traditional Chinese (HK / TW), Korean and Indonesian cards all use this one.
//   2. Japanese back, July 2001 (Pokémon VS) to now: a Poké Ball with bubbles / energy symbols.
//   3. Japanese "Pocket Monsters Card Game" back, 1996 to 2001: an older, simpler Poké Ball.
// Left out on purpose: the Pokémon TCG Pocket app's back (digital only) and one-off promo backs.
//
// NOT CALIBRATED: the numbers below come from those descriptions, not from measuring real photos (none were
// available). Only the blue of the international back is stated in the sources; the Japanese entries carry no
// colour rule, so a Poké Ball without that blue is matched as "Pokémon, design unknown". Send real photos of
// each back (see scripts/ocr-bench.mjs for the folder format) and tune `BALL` and `designs` from them.
//
// This only suggests a category. It never overwrites one the person chose.

export type BackGame = 'pokemon';

export interface BackDesign {
  id: string;
  game: BackGame;
  label: string;
  years: string;
  /** Printed languages (informational: the back alone does not tell English from Chinese or Korean). */
  regions: string;
  /** The colour of the field around the ball (hue in degrees). null: not described, so no colour rule. */
  background: { hue: [number, number]; minSat: number; minShare: number } | null;
  /** True once the numbers were checked against real photos of this back. */
  calibrated: boolean;
}

export const BACK_DESIGNS: BackDesign[] = [
  {
    id: 'pokemon-international', game: 'pokemon', label: 'Pokémon (international)', years: '1999–now',
    regions: 'English, European, Traditional Chinese, Korean, Indonesian',
    background: { hue: [195, 255], minSat: 0.3, minShare: 0.35 }, calibrated: false,
  },
  {
    id: 'pokemon-japan', game: 'pokemon', label: 'Pokémon (Japan)', years: '2001–now', regions: 'Japanese',
    background: null, calibrated: false,
  },
  {
    id: 'pokemon-japan-1996', game: 'pokemon', label: 'Pocket Monsters Card Game (Japan, old)', years: '1996–2001', regions: 'Japanese',
    background: null, calibrated: false,
  },
];

/** What the Poké Ball in the middle looks like: a disc that is part red, part white, with a dark band. */
export const BALL = {
  /** Radius of the disc looked at, as a share of the photo's width (the ball is large and central). */
  radius: 0.3,
  /** Smallest share of the disc that must be red, and white. */
  minRed: 0.12, minWhite: 0.12,
  /** Smallest share of dark (the band and outline). */
  minDark: 0.03,
  /** The red and white halves sit on opposite sides: their centres are at least this far apart, as a share of the radius... */
  minSplit: 0.3,
  /** ...and their middle is within this distance of the disc's centre. */
  maxOffCentre: 0.3,
  /** A match needs at least this score (0–1). A ball without the design's colour counts for `noColour` of its score. */
  minScore: 0.6,
  noColour: 0.7,
};

export interface BackMatch { game: BackGame; design: string | null; score: number }

export const BACK_SIZE = { w: 64, h: 90 };

function hsv(r: number, g: number, b: number) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max / 255 };
}

/** How ball-like the middle of the picture is (0–1), and how much of the rest is blue. `px` is RGBA, w × h. */
export function scoreBack(px: Uint8ClampedArray, w: number, h: number) {
  const cx = w / 2, cy = h / 2, R = BALL.radius * w;
  let n = 0, red = 0, white = 0, dark = 0, rx = 0, ry = 0, wx = 0, wy = 0;
  const rim = { n: 0, hit: new Map<string, number>() };
  const blue = BACK_DESIGNS.filter((d) => d.background);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const c = hsv(px[i], px[i + 1], px[i + 2]);
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (dist <= R) {
        n++;
        if (c.v < 0.25) dark++;
        else if (c.s > 0.5 && c.v > 0.35 && (c.h <= 20 || c.h >= 340)) { red++; rx += x; ry += y; }
        else if (c.s < 0.2 && c.v > 0.8) { white++; wx += x; wy += y; }
      } else if (dist > R * 1.25) {
        rim.n++;
        for (const d of blue) {
          const bg = d.background!;
          if (c.h >= bg.hue[0] && c.h <= bg.hue[1] && c.s >= bg.minSat && c.v >= 0.2) rim.hit.set(d.id, (rim.hit.get(d.id) ?? 0) + 1);
        }
      }
    }
  }
  const redShare = red / Math.max(1, n), whiteShare = white / Math.max(1, n), darkShare = dark / Math.max(1, n);
  let split = 0, off = 1;
  if (red && white) {
    const ax = rx / red, ay = ry / red, bx = wx / white, by = wy / white;
    split = Math.hypot(ax - bx, ay - by) / R; // the halves face each other, whichever way the card is turned
    off = Math.hypot((ax + bx) / 2 - cx, (ay + by) / 2 - cy) / R;
  }
  const ok = redShare >= BALL.minRed && whiteShare >= BALL.minWhite && darkShare >= BALL.minDark && split >= BALL.minSplit && off <= BALL.maxOffCentre;
  // 1 when comfortably past each limit, less near them; 0 when any limit fails.
  const ball = ok ? Math.min(1, Math.min(redShare / BALL.minRed, whiteShare / BALL.minWhite, split / BALL.minSplit, 1.5) / 1.5 + 0.34) : 0;
  const share = (id: string) => (rim.hit.get(id) ?? 0) / Math.max(1, rim.n);
  return { ball, share, redShare, whiteShare, darkShare, split, off };
}

/** The game (and, when told apart, the back design) of a back photo's pixels, or null. */
export function matchBack(px: Uint8ClampedArray, w: number, h: number): BackMatch | null {
  const s = scoreBack(px, w, h);
  if (!s.ball) return null;
  const coloured = BACK_DESIGNS.find((d) => d.background && s.share(d.id) >= d.background.minShare);
  const score = coloured ? s.ball : s.ball * BALL.noColour;
  if (score < BALL.minScore) return null;
  return { game: 'pokemon', design: coloured?.id ?? null, score };
}

/** Look at a back photo in the browser. A landscape photo is turned upright first. Never throws. */
export async function classifyBack(photo: Blob): Promise<BackMatch | null> {
  try {
    const bmp = await createImageBitmap(photo);
    const { w, h } = BACK_SIZE;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    if (bmp.width > bmp.height * 1.1) { g.translate(w, 0); g.rotate(Math.PI / 2); g.drawImage(bmp, 0, 0, h, w); }
    else g.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    return matchBack(g.getImageData(0, 0, w, h).data, w, h);
  } catch {
    return null;
  }
}

/** The shop's Pokémon category, by name (the ids come from the server), or null. */
export function pokemonCategory<T extends { id: string; name: string; active?: number }>(categories: T[] | undefined): T | null {
  return (categories ?? []).find((c) => c.active !== 0 && /pok[eé]mon|寶可夢|宝可梦|神奇寶貝|ポケモン|ポケットモンスター/i.test(c.name)) ?? null;
}
