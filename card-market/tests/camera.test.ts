import { describe, expect, it } from 'vitest';
import { correlation, findInStill, frameToVideo, sample, type Grey } from '@/lib/camera';

// A 1920×1080 video shown object-cover in a 400×800 portrait screen, with a 300×419 frame in the middle.
const screen = { left: 0, top: 0, width: 400, height: 800 };
const frame = { left: 50, top: 190.5, width: 300, height: 419 };

/** The <video> rect as getBoundingClientRect() reports it under a CSS scale(z) about its centre. */
const zoomed = (z: number) => ({ left: 200 - 200 * z, top: 400 - 400 * z, width: 400 * z, height: 800 * z });

describe('frameToVideo', () => {
  it('maps the frame to the middle of the video at 1×', () => {
    const r = frameToVideo(screen, frame, 1920, 1080);
    const s = 800 / 1080; // object-cover: the height fills the screen
    expect(r.sw).toBeCloseTo(300 / s);
    expect(r.sh).toBeCloseTo(419 / s);
    expect(r.sx + r.sw / 2).toBeCloseTo(960);
    expect(r.sy + r.sh / 2).toBeCloseTo(540);
  });

  it('regression: at 2× it takes half the size, not a quarter (the zoom was counted twice)', () => {
    const one = frameToVideo(zoomed(1), frame, 1920, 1080);
    const two = frameToVideo(zoomed(2), frame, 1920, 1080);
    expect(two.sw).toBeCloseTo(one.sw / 2);
    expect(two.sh).toBeCloseTo(one.sh / 2);
    expect(two.sx + two.sw / 2).toBeCloseTo(960); // still centred
    expect(two.sy + two.sh / 2).toBeCloseTo(540);
  });

  it('never reaches outside the video', () => {
    const r = frameToVideo(screen, { left: -2000, top: -100, width: 5000, height: 2000 }, 1920, 1080);
    expect(r.sx).toBe(0);
    expect(r.sy).toBe(0);
    expect(r.sx + r.sw).toBeLessThanOrEqual(1920);
    expect(r.sy + r.sh).toBeLessThanOrEqual(1080);
  });
});

describe('findInStill (the frame in a full-resolution photo)', () => {
  // A made-up scene, a 4000×3000 photo of it (kept as a 400×300 grey copy) and a 1920×1080 video that is the
  // photo's middle, shifted a little against the usual sensor crop.
  const scene = (x: number, y: number) => 128 + 60 * Math.sin(x / 37) * Math.cos(y / 53) + 40 * Math.sin((x + 2 * y) / 91);
  const k = 0.1;
  const grey: Grey = { data: new Float32Array(400 * 300), w: 400, h: 300 };
  for (let j = 0; j < 300; j++) for (let i = 0; i < 400; i++) grey.data[j * 400 + i] = scene(i / k, j / k);
  const s = Math.min(4000 / 1920, 3000 / 1080), ox = (4000 - 1920 * s) / 2, oy = (3000 - 1080 * s) / 2;
  const crop = { sx: 700, sy: 200, sw: 500, sh: 698 };
  const videoOf = (shift: number): Grey => {
    const g: Grey = { data: new Float32Array(1920 * 1080), w: 1920, h: 1080 };
    for (let v = 0; v < 1080; v++) for (let u = 0; u < 1920; u++) g.data[v * 1920 + u] = scene(ox + (u + shift) * s, oy + v * s);
    return g;
  };

  it('finds the frame, also when the photo is framed a little differently', () => {
    const ref = sample(videoOf(30), { x: crop.sx, y: crop.sy, w: crop.sw, h: crop.sh })!;
    const hit = findInStill(ref, grey, k, { w: 4000, h: 3000 }, 1920, 1080, crop)!;
    expect(hit.score).toBeGreaterThan(0.95);
    expect(hit.box.x).toBeCloseTo(ox + (crop.sx + 30) * s, -1);
  });

  it('gives up when the photo shows something else (the card moved)', () => {
    const other = Float32Array.from({ length: 24 * 34 }, (_, i) => 100 + 50 * Math.sin(i * 1.7));
    expect(findInStill(other, grey, k, { w: 4000, h: 3000 }, 1920, 1080, crop)).toBeNull();
  });

  it('correlation is 1 for the same picture and 0 for a flat one', () => {
    const a = Float32Array.from([1, 5, 3, 9]);
    expect(correlation(a, a)).toBeCloseTo(1);
    expect(correlation(a, Float32Array.from([2, 2, 2, 2]))).toBe(0);
  });
});
