// Which game a card is from, told by the pattern on its BACK. Pokémon card backs all carry a Poké Ball in the
// middle and a yellow "Pokémon" lettering, and only a few designs exist, so a back photo is a cheap, strong
// sign of a Pokémon card before any text is read.
//
// The designs (checked against photos of each; see tests/fixtures/backs.json):
//   1. International, 1999 to now: deep-blue swirl, ball in the middle, yellow "Pokémon" logo at the top and,
//      upside down, at the bottom; plain dark-blue edge. English, European, Traditional Chinese, Korean,
//      Indonesian cards. (The digital "TCG Pocket" back looks the same to this check: blue, ball, two logos.)
//   2. Japan, July 2001 (Pokémon VS) to now: gold border, rainbow rays from the ball, energy bubbles, the
//      same two logos.
//   3. Japan, 1996 to 2001 ("Pocket Monsters Card Game", the "old back"): blue with white rays, a larger ball
//      with a tan lower half, yellow "POCKET MONSTERS" arching over it and a "CARD GAME" ribbon under it, and
//      no logo at the top and bottom.
// Left out on purpose: one-off promo backs.
//
// How it is told: (a) a Poké Ball near the middle — red cap above a lighter lower half; and (b) the yellow
// lettering in the right places for one of the designs. Both are needed, so a red-and-white picture alone
// does not count. Every number is in `BACK_RULES` / `BACK_DESIGNS` below. They were fitted to ONE photo of
// each design plus a graded-card copy, so they are a starting point: add photos of each back (and of other
// card games' backs, which must NOT match) to tests/fixtures/backs.json and tune from there.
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
  /** How its yellow lettering is laid out: 'logos' = at the top and the bottom; 'ribbon' = arched text and a ribbon around the ball. */
  lettering: 'logos' | 'ribbon';
  /** Smallest share of the outer ring that is gold (the Japanese border); null: no rule. */
  goldRing: number | null;
  /** Smallest share of the photo that is blue; null: no rule. */
  blue: number | null;
  /** Tried in this order; the first whose rules all hold names the design. */
  order: number;
}

export const BACK_DESIGNS: BackDesign[] = [
  { id: 'pokemon-japan-1996', game: 'pokemon', label: 'Pocket Monsters Card Game (Japan, old back)', years: '1996–2001', regions: 'Japanese', lettering: 'ribbon', goldRing: null, blue: 0.3, order: 1 },
  { id: 'pokemon-japan', game: 'pokemon', label: 'Pokémon (Japan)', years: '2001–now', regions: 'Japanese', lettering: 'logos', goldRing: 0.12, blue: null, order: 2 },
  { id: 'pokemon-international', game: 'pokemon', label: 'Pokémon (international)', years: '1999–now', regions: 'English, European, Traditional Chinese, Korean, Indonesian', lettering: 'logos', goldRing: null, blue: 0.4, order: 3 },
];

export const BACK_RULES = {
  /** The ball is looked for in this window (shares of the photo's width / height), at these radii (share of the width). */
  window: { x: [0.35, 0.65], y: [0.28, 0.62] } as { x: [number, number]; y: [number, number] },
  radii: [0.12, 0.17, 0.22],
  /** In the ball: the share of the upper half that is red, and of the lower half that is light (white, grey or tan). */
  minRed: 0.5, minLight: 0.5,
  /**
   * Yellow lettering is looked for in strips one sixth of the photo tall, slid over the rows so a card framed a
   * little high or low still counts. A strip "has lettering" above this share of yellow. Logos: one strip in the
   * top 45% and one in the bottom 45%. Ribbon: one strip starting under the ball and a thinner one above it.
   */
  logoBand: 0.06,
  /** The top and bottom logos are the same lettering turned round, so they are about equally yellow (smaller / larger). */
  logoBalance: 0.6,
  ribbonBand: 0.1, ribbonUpper: 0.03,
  /** Width of the outer ring that is checked for the gold border, as a share of the photo. */
  ring: 0.12,
  /** A match needs the ball and the lettering; the score is the ball's. */
  minScore: 0.5,
};

export interface BackMatch { game: BackGame; design: string | null; score: number }

export const BACK_SIZE = { w: 64, h: 90 };

function toHsv(px: Uint8ClampedArray) {
  const n = px.length / 4;
  const H = new Float32Array(n), S = new Float32Array(n), V = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const r = px[p * 4], g = px[p * 4 + 1], b = px[p * 4 + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    H[p] = h; S[p] = max ? d / max : 0; V[p] = max / 255;
  }
  return { H, S, V };
}

const isRed = (h: number, s: number, v: number) => (h <= 22 || h >= 335) && s > 0.45 && v > 0.3;
const isLight = (_h: number, s: number, v: number) => v > 0.5 && s < 0.5; // white, grey, tan
const isYellow = (h: number, s: number, v: number) => h >= 36 && h <= 62 && s > 0.5 && v > 0.6;
const isGold = (h: number, s: number, v: number) => h >= 36 && h <= 62 && s > 0.45 && v > 0.5;
const isBlue = (h: number, s: number, v: number) => h >= 195 && h <= 260 && s > 0.3 && v > 0.2;

/** What one orientation of the photo shows. `px` is RGBA, w × h. */
export function backFeatures(px: Uint8ClampedArray, w: number, h: number) {
  const { H, S, V } = toHsv(px);
  const R = BACK_RULES;
  // The Poké Ball: the best disc in the window whose upper half is red and whose lower half is light.
  let ball = 0;
  for (const rr of R.radii) {
    const r = Math.max(3, Math.round(rr * w));
    for (let cy = Math.round(R.window.y[0] * h); cy <= Math.round(R.window.y[1] * h); cy++) {
      for (let cx = Math.round(R.window.x[0] * w); cx <= Math.round(R.window.x[1] * w); cx++) {
        let red = 0, up = 0, light = 0, low = 0;
        for (let y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y++) {
          for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++) {
            if (Math.hypot(x - cx, y - cy) > r) continue;
            const p = y * w + x;
            if (y < cy - 1) { up++; if (isRed(H[p], S[p], V[p])) red++; }
            else if (y > cy + 1) { low++; if (isLight(H[p], S[p], V[p])) light++; }
          }
        }
        if (up < 10 || low < 10) continue;
        ball = Math.max(ball, Math.min(red / up, light / low));
      }
    }
  }
  // Yellow per row, then in strips of a sixth of the photo.
  const rowYellow = new Array<number>(h).fill(0);
  let blue = 0, ring = 0, ringGold = 0;
  const rx = R.ring * w, ry = R.ring * h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (isYellow(H[p], S[p], V[p])) rowYellow[y]++;
      if (isBlue(H[p], S[p], V[p])) blue++;
      if (x < rx || x >= w - rx || y < ry || y >= h - ry) { ring++; if (isGold(H[p], S[p], V[p])) ringGold++; }
    }
  }
  const strip = Math.round(h / 6);
  /** The most yellow in any strip whose top row is between the two shares of the photo's height. */
  const best = (from: number, to: number) => {
    let top = 0;
    for (let s0 = Math.round(from * h); s0 <= Math.round(to * h) && s0 + strip <= h; s0++) {
      let n = 0;
      for (let y = s0; y < s0 + strip; y++) n += rowYellow[y];
      top = Math.max(top, n / (strip * w));
    }
    return top;
  };
  return {
    ball, blue: blue / (w * h), goldRing: ringGold / Math.max(1, ring),
    logoTop: best(0, 0.45 - 1 / 6), logoBottom: best(0.55, 1 - 1 / 6),
    // The ribbon sits under the ball (its tan lower half is above this), the arched lettering round and above it.
    ribbonBelow: best(0.58, 0.66), ribbonAbove: best(0.15, 0.4),
  };
}

type Features = ReturnType<typeof backFeatures>;

/** Which designs the features fit, best first. */
function designsFor(f: Features) {
  const R = BACK_RULES;
  const logos = f.logoTop >= R.logoBand && f.logoBottom >= R.logoBand && Math.min(f.logoTop, f.logoBottom) / Math.max(f.logoTop, f.logoBottom) >= R.logoBalance;
  // The old back has no logos at the top and bottom; the others' logos would otherwise pass for ribbon lettering.
  const ribbon = !logos && f.ribbonBelow >= R.ribbonBand && f.ribbonAbove >= R.ribbonUpper;
  const fits = (d: BackDesign) =>
    (d.lettering === 'logos' ? logos : ribbon) && (d.goldRing === null || f.goldRing >= d.goldRing) && (d.blue === null || f.blue >= d.blue);
  return { lettering: logos || ribbon, design: [...BACK_DESIGNS].sort((a, b) => a.order - b.order).find(fits) ?? null };
}

/** The game (and, when told apart, the back design) shown by a back photo's pixels, or null. The card may be upside down. */
export function matchBack(px: Uint8ClampedArray, w: number, h: number): BackMatch | null {
  const turned = new Uint8ClampedArray(px.length); // the photo turned half a circle
  for (let p = 0; p < w * h; p++) turned.set(px.subarray(p * 4, p * 4 + 4), (w * h - 1 - p) * 4);
  let best: BackMatch | null = null;
  for (const img of [px, turned]) {
    const f = backFeatures(img, w, h);
    const d = designsFor(f);
    if (!d.lettering || f.ball < BACK_RULES.minScore) continue;
    if (!best || f.ball > best.score) best = { game: 'pokemon', design: d.design?.id ?? null, score: f.ball };
  }
  return best;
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
