import { describe, expect, it } from 'vitest';
import fx from './fixtures/backs.json';
import { BACK_DESIGNS, BACK_SIZE, matchBack, pokemonCategory } from '@/lib/card-backs';

const { w: W, h: H } = BACK_SIZE;

/** 64×90 RGBA of a real back (tests/fixtures/backs.json: thumbnails of photos of each design). */
function real(name: keyof typeof fx.images) {
  const rgb = Buffer.from(fx.images[name], 'base64');
  const px = new Uint8ClampedArray(W * H * 4);
  for (let p = 0; p < W * H; p++) px.set([rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2], 255], p * 4);
  return px;
}
const turned = (px: Uint8ClampedArray) => { const o = new Uint8ClampedArray(px.length); for (let p = 0; p < W * H; p++) o.set(px.subarray(p * 4, p * 4 + 4), (W * H - 1 - p) * 4); return o; };
/** The photo moved by (dx, dy) pixels, the edge repeated: a card framed a little off. */
const shifted = (px: Uint8ClampedArray, dx: number, dy: number) => {
  const o = new Uint8ClampedArray(px.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = Math.min(W - 1, Math.max(0, x - dx)), sy = Math.min(H - 1, Math.max(0, y - dy));
    o.set(px.subarray((sy * W + sx) * 4, (sy * W + sx) * 4 + 4), (y * W + x) * 4);
  }
  return o;
};
const brighter = (px: Uint8ClampedArray, k: number) => { const o = new Uint8ClampedArray(px); for (let i = 0; i < o.length; i += 4) { o[i] *= k; o[i + 1] *= k; o[i + 2] *= k; } return o; };
/** Paint a rectangle (shares of the photo) one colour. */
const paint = (px: Uint8ClampedArray, [x0, y0, x1, y1]: number[], c: [number, number, number]) => {
  const o = new Uint8ClampedArray(px);
  for (let y = Math.round(y0 * H); y < Math.round(y1 * H); y++) for (let x = Math.round(x0 * W); x < Math.round(x1 * W); x++) o.set([...c, 255], (y * W + x) * 4);
  return o;
};
function noise(seed: number) {
  let s = seed;
  const px = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < px.length; i += 4) { s = (s * 1664525 + 1013904223) >>> 0; px[i] = s >>> 24; px[i + 1] = (s >>> 16) & 255; px[i + 2] = (s >>> 8) & 255; px[i + 3] = 255; }
  return px;
}

const EXPECTED = { intl: 'pokemon-international', pocket: 'pokemon-international', jp: 'pokemon-japan', jp_slab: 'pokemon-japan', jp_old: 'pokemon-japan-1996' } as const;

describe('back designs (settings)', () => {
  it('has 3 to 5 designs, each with its own id and order, all Pokémon', () => {
    expect(BACK_DESIGNS.length).toBeGreaterThanOrEqual(3);
    expect(BACK_DESIGNS.length).toBeLessThanOrEqual(5);
    expect(new Set(BACK_DESIGNS.map((d) => d.id)).size).toBe(BACK_DESIGNS.length);
    expect(new Set(BACK_DESIGNS.map((d) => d.order)).size).toBe(BACK_DESIGNS.length);
    expect(BACK_DESIGNS.every((d) => d.game === 'pokemon')).toBe(true);
  });
});

describe('matchBack on real photos of each back', () => {
  for (const [name, design] of Object.entries(EXPECTED)) {
    it(`${name} is Pokémon, ${design}`, () => {
      expect(matchBack(real(name as keyof typeof EXPECTED), W, H)).toMatchObject({ game: 'pokemon', design });
    });
    it(`${name} upside down is the same`, () => {
      expect(matchBack(turned(real(name as keyof typeof EXPECTED)), W, H)).toMatchObject({ game: 'pokemon', design });
    });
  }

  it('still Pokémon when the card is framed a few pixels off, or lit differently', () => {
    for (const name of Object.keys(EXPECTED) as (keyof typeof EXPECTED)[]) {
      for (const [dx, dy] of [[3, 0], [-3, 0], [0, 4], [0, -4], [3, 4], [-3, -4]]) expect(matchBack(shifted(real(name), dx, dy), W, H)?.game, `${name} ${dx},${dy}`).toBe('pokemon');
      for (const k of [0.8, 1.15]) expect(matchBack(brighter(real(name), k), W, H)?.game, `${name} x${k}`).toBe('pokemon');
    }
  });
});

describe('matchBack is not fooled', () => {
  it('a plain, or busy, picture is not a Pokémon back', () => {
    expect(matchBack(paint(real('intl'), [0, 0, 1, 1], [128, 128, 128]), W, H)).toBeNull();
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) expect(matchBack(noise(seed), W, H)).toBeNull();
  });
  it('the ball without the lettering is not enough', () => {
    // The old back with everything round the ball painted blue: only the ball is left.
    let px = real('jp_old');
    for (const box of [[0, 0, 1, 0.3], [0, 0.62, 1, 1], [0, 0, 0.3, 1], [0.7, 0, 1, 1]]) px = paint(px, box, [20, 30, 120]);
    expect(matchBack(px, W, H)).toBeNull();
  });
  it('the lettering without the ball is not enough', () => {
    expect(matchBack(paint(real('intl'), [0.3, 0.3, 0.7, 0.62], [30, 60, 160]), W, H)).toBeNull();
  });
});

describe('pokemonCategory', () => {
  const cats = [{ id: 'a', name: 'Yu-Gi-Oh!', active: 1 }, { id: 'b', name: '寶可夢 Pokémon', active: 1 }, { id: 'c', name: 'Pokemon (old)', active: 0 }];
  it('finds the active Pokémon category by name', () => expect(pokemonCategory(cats)?.id).toBe('b'));
  it('is null when there is none', () => {
    expect(pokemonCategory([cats[0]])).toBeNull();
    expect(pokemonCategory(undefined)).toBeNull();
  });
});
