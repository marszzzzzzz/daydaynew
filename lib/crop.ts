// Which part of the live video sits under the on-screen frame (the card outline).
// `vr` is the <video> element's getBoundingClientRect(). The element is zoomed with CSS `transform: scale(zoom)`,
// and getBoundingClientRect already includes that transform, so `vr` is the zoomed size. The scale from video
// pixels to screen pixels comes straight from it. Do NOT multiply by the zoom again: that counted the zoom
// twice, so at 2× the saved photo and the sharpness reading covered only about half of what the frame showed.

export interface Rect { left: number; top: number; width: number; height: number }
export interface VideoCrop { sx: number; sy: number; sw: number; sh: number }

/** The framed area in video pixels (the video is object-cover inside its box, then scaled by the zoom). */
export function videoCrop(vr: Rect, fr: Rect, videoWidth: number, videoHeight: number): VideoCrop {
  const s = Math.max(vr.width / videoWidth, vr.height / videoHeight);
  const ox = (vr.width - videoWidth * s) / 2, oy = (vr.height - videoHeight * s) / 2;
  const sx = Math.max(0, (fr.left - vr.left - ox) / s), sy = Math.max(0, (fr.top - vr.top - oy) / s);
  return { sx, sy, sw: Math.min(videoWidth - sx, fr.width / s), sh: Math.min(videoHeight - sy, fr.height / s) };
}
