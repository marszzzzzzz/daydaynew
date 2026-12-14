import { describe, expect, it } from 'vitest';
import { BACK_SIZE, BACK_DESIGNS, BALL, matchBack, pokemonCategory } from '@/lib/card-backs';

const { w: W, h: H } = BACK_SIZE;
type RGB = [number, number, number];
const BLUE: RGB = [20, 70, 200], RED: RGB = [220, 30, 40], WHITE: RGB = [250, 250, 250], BLACK: RGB = [15, 15, 15];

/** A card photo: `bg` everywhere, and a Poké Ball (half red, half white, a dark band) in the middle if asked. */
function card(bg: RGB, ball?: { axis: 'v' | 'h'; r?: number; dx?: number; red?: RGB; white?: RGB }) {
  const px = new Uint8ClampedArray(W * H * 4);
  const cx = W / 2 + (ball?.dx ?? 0), cy = H / 2, R = (ball?.r ?? 0.27) * W;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = bg;
    if (ball) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d <= R) {
        const t = ball.axis === 'v' ? y + 0.5 - cy : x + 0.5 - cx; // which half
        c = Math.abs(t) < R * 0.12 || d > R * 0.93 ? BLACK : t < 0 ? (ball.red ?? RED) : (ball.white ?? WHITE);
      }
    }
    px.set([...c, 255], (y * W + x) * 4);
  }
  return px;
}

/** Fixed pseudo-random pixels, like busy artwork on the front of a card. */
function noise(seed: number) {
  let s = seed;
  const px = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < px.length; i += 4) {
    s = (s * 1664525 + 1013904223) >>> 0;
    px[i] = s >>> 24; px[i + 1] = (s >>> 16) & 255; px[i + 2] = (s >>> 8) & 255; px[i + 3] = 255;
  }
  return px;
}

describe('card back designs', () => {
  it('lists the designs, each with an id of its own and the game', () => {
    expect(new Set(BACK_DESIGNS.map((d) => d.id)).size).toBe(BACK_DESIGNS.length);
    expect(BACK_DESIGNS.length).toBeGreaterThanOrEqual(3);
    expect(BACK_DESIGNS.length).toBeLessThanOrEqual(5);
    expect(BACK_DESIGNS.every((d) => d.game === 'pokemon')).toBe(true);
  });
});

describe('matchBack', () => {
  it('a Poké Ball on a blue field is the international Pokémon back', () => {
    const m = matchBack(card(BLUE, { axis: 'v' }), W, H);
    expect(m).toMatchObject({ game: 'pokemon', design: 'pokemon-international' });
    expect(m!.score).toBeGreaterThanOrEqual(BALL.minScore);
  });

  it('works when the card is turned upside down or on its side', () => {
    expect(matchBack(card(BLUE, { axis: 'v', red: WHITE, white: RED }), W, H)?.game).toBe('pokemon');
    expect(matchBack(card(BLUE, { axis: 'h' }), W, H)?.game).toBe('pokemon');
  });

  it('a Poké Ball without the blue is still Pokémon, design not told', () => {
    const m = matchBack(card([60, 30, 30], { axis: 'v' }), W, H);
    expect(m?.game).toBe('pokemon');
    expect(m?.design).toBeNull();
  });

  it('a blue card with no ball is not a Pokémon back', () => {
    expect(matchBack(card(BLUE), W, H)).toBeNull();
  });

  it('a plain or busy picture is not a Pokémon back', () => {
    expect(matchBack(card([128, 128, 128]), W, H)).toBeNull();
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) expect(matchBack(noise(seed), W, H)).toBeNull();
  });

  it('a red disc, or a white disc, alone is not a ball', () => {
    expect(matchBack(card(BLUE, { axis: 'v', white: RED }), W, H)).toBeNull();
    expect(matchBack(card(BLUE, { axis: 'v', red: WHITE }), W, H)).toBeNull();
  });

  it('a small ball in a corner is not the central ball', () => {
    expect(matchBack(card(BLUE, { axis: 'v', r: 0.1, dx: 22 }), W, H)).toBeNull();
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
