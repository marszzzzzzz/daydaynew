// Camera geometry, kept free of the DOM so it can be tested.

export interface Rect { left: number; top: number; width: number; height: number }

/**
 * The part of the video under the on-screen frame, in video pixels.
 * `video` is the <video> element's getBoundingClientRect(): it already includes any CSS transform (the
 * digital zoom is a CSS scale), so the zoom must not be applied again. The video is drawn object-cover,
 * centred inside that rect.
 */
export function frameToVideo(video: Rect, frame: Rect, videoWidth: number, videoHeight: number) {
  const s = Math.max(video.width / videoWidth, video.height / videoHeight);
  const ox = (video.width - videoWidth * s) / 2, oy = (video.height - videoHeight * s) / 2;
  const sx = Math.max(0, (frame.left - video.left - ox) / s), sy = Math.max(0, (frame.top - video.top - oy) / s);
  return { sx, sy, sw: Math.min(videoWidth - sx, frame.width / s), sh: Math.min(videoHeight - sy, frame.height / s) };
}

// --- a full-resolution still for reading ---------------------------------------------------------------
// A frame of the live video is soft and small (often 1080 px across), so the card number's tiny print blurs.
// Where the browser can take a real photo with the camera (ImageCapture.takePhoto, Chrome on Android), the
// copy that is read is cut from that photo instead. The photo may cover more of the scene than the video, so
// the frame is found in it by matching against a tiny copy of the video frame taken at the moment of the tap;
// when nothing matches well (the card moved, or the photo is framed differently), the video frame is used.

/** A grey image as one number per pixel, row by row. */
export interface Grey { data: Float32Array; w: number; h: number }
export interface Box { x: number; y: number; w: number; h: number }

/** Size of the tiny copies that are compared. */
export const REF_SIZE = { w: 24, h: 34 };
/** How alike the tiny copies must be (Pearson correlation) for the photo to be used. */
export const MATCH_MIN = 0.8;

export function toGrey(px: Uint8ClampedArray, w: number, h: number): Grey {
  const data = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) data[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  return { data, w, h };
}

/** Sample `box` (in the grey image's pixels) onto a w×h grid, bilinear; null when the box leaves the image. */
export function sample(g: Grey, box: Box, w = REF_SIZE.w, h = REF_SIZE.h): Float32Array | null {
  if (box.x < 0 || box.y < 0 || box.x + box.w > g.w || box.y + box.h > g.h || box.w < 2 || box.h < 2) return null;
  const out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    const fy = Math.min(g.h - 1.001, box.y + ((j + 0.5) / h) * box.h - 0.5);
    const y0 = Math.max(0, Math.floor(fy)), ty = Math.max(0, fy - y0);
    for (let i = 0; i < w; i++) {
      const fx = Math.min(g.w - 1.001, box.x + ((i + 0.5) / w) * box.w - 0.5);
      const x0 = Math.max(0, Math.floor(fx)), tx = Math.max(0, fx - x0);
      const a = g.data[y0 * g.w + x0], b = g.data[y0 * g.w + x0 + 1];
      const c = g.data[(y0 + 1) * g.w + x0], d = g.data[(y0 + 1) * g.w + x0 + 1];
      out[j * w + i] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    }
  }
  return out;
}

/** Pearson correlation of two equal-length arrays (0 when either is flat). */
export function correlation(a: Float32Array, b: Float32Array) {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

/**
 * Where the video's crop most likely sits in a still photo, in the photo's pixels: the video is taken as the
 * photo's middle at the same scale across its narrower fit (the usual sensor crop), then nearby sizes and
 * shifts are tried against `ref` (the tiny copy of the video crop). `grey` is a small grey copy of the photo
 * and `k` its scale (grey px per photo px). Returns null when no candidate reaches MATCH_MIN.
 */
export function findInStill(ref: Float32Array, grey: Grey, k: number, still: { w: number; h: number }, videoW: number, videoH: number, crop: { sx: number; sy: number; sw: number; sh: number }): { box: Box; score: number } | null {
  const s = Math.min(still.w / videoW, still.h / videoH);
  const ox = (still.w - videoW * s) / 2, oy = (still.h - videoH * s) / 2;
  const cx = ox + (crop.sx + crop.sw / 2) * s, cy = oy + (crop.sy + crop.sh / 2) * s;
  let best: { box: Box; score: number } | null = null;
  for (const z of [0.92, 0.96, 1, 1.04, 1.08]) {
    const w = crop.sw * s * z, h = crop.sh * s * z;
    for (let dy = -0.06; dy <= 0.0601; dy += 0.02) {
      for (let dx = -0.06; dx <= 0.0601; dx += 0.02) {
        const box = { x: cx + dx * w - w / 2, y: cy + dy * h - h / 2, w, h };
        const got = sample(grey, { x: box.x * k, y: box.y * k, w: box.w * k, h: box.h * k });
        if (!got) continue;
        const score = correlation(ref, got);
        if (!best || score > best.score) best = { box, score };
      }
    }
  }
  return best && best.score >= MATCH_MIN ? best : null;
}
