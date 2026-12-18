'use client';
// Continuous capture (spec §10.3): rear camera, a card-shaped frame, tap to shoot the front, then the back
// (or skip it), then the next card — up to 10 in a row. A live sharpness reading tells the user when the
// printed text is crisp enough to read; text recognition runs in the background while they keep shooting.
import { Images, X, Zap, ZapOff } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArtFlip, ArtFrame, ArtStack, ArtTap } from '@/components/guide/Art';
import { Tour, useTour } from '@/components/guide/Tour';
import { BATCH_MAX, batch, useBatch } from '@/lib/batch';
import { useT } from '@/lib/i18n';
import { REF_SIZE, findInStill, frameToVideo, toGrey } from '@/lib/camera';
import { shrinkPhoto } from '@/lib/image';
import type { PhotoSide } from '@/lib/types';

const OUT_MAX = 1600; // longest side of a saved photo (spec §5)
const OCR_MAX = 2400; // longest side of the copy that is read (kept on the device, never uploaded)
const SHARP = 60; // Laplacian variance above which small text usually reads

const STILL_WAIT_MS = 3000; // a camera that takes longer than this to give a photo is not waited for

type Crop = { sx: number; sy: number; sw: number; sh: number };
type StillCamera = new (track: MediaStreamTrack) => { takePhoto(): Promise<Blob> };

/** A real photo from the camera where the browser can take one (Chrome on Android; not Safari): else null. */
async function takeStill(track: MediaStreamTrack | null): Promise<Blob | null> {
  const IC = (globalThis as { ImageCapture?: StillCamera }).ImageCapture;
  if (!IC || !track || track.readyState !== 'live') return null;
  try {
    return await Promise.race([new IC(track).takePhoto(), new Promise<null>((r) => setTimeout(() => r(null), STILL_WAIT_MS))]);
  } catch { return null; }
}

/**
 * The framed card cut from a full-resolution photo, for reading only (lib/camera.ts finds the frame in it).
 * Null when there is no photo, it is no sharper than the video, or the frame can't be found in it.
 */
async function cutFromStill(track: MediaStreamTrack | null, ref: Float32Array, videoW: number, videoH: number, r: Crop): Promise<Blob | null> {
  const photo = await takeStill(track);
  if (!photo) return null;
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(photo, { imageOrientation: 'from-image' }); } catch { return null; }
  try {
    if ((bmp.width > bmp.height) !== (videoW > videoH)) return null; // turned differently from the video
    if (Math.max(bmp.width, bmp.height) < Math.max(videoW, videoH) * 1.15) return null; // no sharper than the video
    const k = 400 / Math.max(bmp.width, bmp.height);
    const sc = document.createElement('canvas');
    sc.width = Math.round(bmp.width * k); sc.height = Math.round(bmp.height * k);
    const sg = sc.getContext('2d', { willReadFrequently: true })!;
    sg.drawImage(bmp, 0, 0, sc.width, sc.height);
    const hit = findInStill(ref, toGrey(sg.getImageData(0, 0, sc.width, sc.height).data, sc.width, sc.height), k, { w: bmp.width, h: bmp.height }, videoW, videoH, r);
    if (!hit) return null;
    // A small margin around the card: the reading doesn't mind it, and a slightly-off match keeps the edges.
    const m = 0.03, b = hit.box;
    const x0 = Math.max(0, b.x - b.w * m), y0 = Math.max(0, b.y - b.h * m);
    const x1 = Math.min(bmp.width, b.x + b.w * (1 + m)), y1 = Math.min(bmp.height, b.y + b.h * (1 + m));
    const scale = Math.min(1, OCR_MAX / Math.max(x1 - x0, y1 - y0));
    const out = document.createElement('canvas');
    out.width = Math.round((x1 - x0) * scale); out.height = Math.round((y1 - y0) * scale);
    const og = out.getContext('2d')!;
    og.imageSmoothingQuality = 'high';
    og.drawImage(bmp, x0, y0, x1 - x0, y1 - y0, 0, 0, out.width, out.height);
    return await new Promise<Blob | null>((res) => out.toBlob(res, 'image/jpeg', 0.95));
  } catch { return null; } finally { bmp.close(); }
}

/** Variance of the Laplacian on a small grey copy of the framed area: a cheap focus/blur score. */
function sharpness(g: CanvasRenderingContext2D, w: number, h: number) {
  const d = g.getImageData(0, 0, w, h).data;
  const grey = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) grey[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  let sum = 0, sq = 0, n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w];
      sum += l; sq += l * l; n++;
    }
  }
  const mean = sum / n;
  return sq / n - mean * mean;
}

export function BatchCamera({ onReview, onClose, defaultPublic }: { onReview: () => void; onClose: () => void; defaultPublic: boolean }) {
  const { t } = useT();
  const cards = useBatch();
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLButtonElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [galleryMsg, setGalleryMsg] = useState<string | null>(null); // photos from the gallery that could not be read
  const [ready, setReady] = useState(false);
  const [torchOk, setTorchOk] = useState(false);
  const [torch, setTorch] = useState(false);
  const [zoom, setZoom] = useState<1 | 2>(1);
  const [sharp, setSharp] = useState(false);
  const [flashKey, setFlashKey] = useState(0);
  const tour = useTour('camera', true, 900);
  const [sheet, setSheet] = useState<string | null>(null);
  // The card waiting for its back photo, and a retake the next tap should fill instead.
  const [awaitingBack, setAwaitingBack] = useState<string | null>(null);
  const [retake, setRetake] = useState<{ key: string; side: PhotoSide } | null>(null);
  const full = cards.length >= BATCH_MAX && !awaitingBack && !retake;
  const side: PhotoSide = retake?.side ?? (awaitingBack ? 'BACK' : 'FRONT');
  const current = retake ? cards.findIndex((c) => c.key === retake.key) + 1 : awaitingBack ? cards.findIndex((c) => c.key === awaitingBack) + 1 : cards.length + 1;

  // Rear camera, as sharp as the device offers.
  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setCamError(t('batch.noCamera')); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
        if (stopped) { stream.getTracks().forEach((x) => x.stop()); return; }
        const v = video.current!;
        v.srcObject = stream;
        await v.play().catch(() => undefined);
        track.current = stream.getVideoTracks()[0] ?? null;
        const caps = (track.current?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
        setTorchOk(!!caps.torch);
        setReady(true);
      } catch (e) {
        setCamError((e as Error)?.name === 'NotAllowedError' ? t('batch.denied') : t('batch.noCamera'));
      }
    })();
    return () => { stopped = true; stream?.getTracks().forEach((x) => x.stop()); };
  }, [t]);

  /** The part of the video under the frame, in video pixels. `zoom` is a dependency: the rect changes with it. */
  const crop = useCallback(() => {
    const v = video.current, f = frame.current;
    if (!v || !f || !v.videoWidth) return null;
    return frameToVideo(v.getBoundingClientRect(), f.getBoundingClientRect(), v.videoWidth, v.videoHeight);
  }, [zoom]);

  // Live sharpness of the framed area, a few times a second.
  useEffect(() => {
    if (!ready) return;
    const c = document.createElement('canvas');
    c.width = 96; c.height = 134;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const id = setInterval(() => {
      const r = crop();
      if (!r || !video.current) return;
      g.drawImage(video.current, r.sx, r.sy, r.sw, r.sh, 0, 0, c.width, c.height);
      setSharp(sharpness(g, c.width, c.height) >= SHARP); // re-renders only when it flips
    }, 300);
    return () => clearInterval(id);
  }, [ready, crop]);

  async function toggleTorch() {
    const next = !torch;
    try {
      await track.current?.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorch(next);
    } catch { setTorchOk(false); }
  }

  // The flow as of the last photo placed, so several gallery photos in one pick go front, back, front…
  // (state alone would still hold the step from before the pick).
  const flow = useRef({ retake, awaitingBack });
  flow.current = { retake, awaitingBack };

  /** Put a photo where the flow expects it: a retake, the waiting card's back, or a new card's front. */
  function place(blob: Blob, ocr?: Blob) {
    const { retake: re, awaitingBack: waiting } = flow.current;
    if (re) {
      batch.setPhoto(re.key, re.side, blob, ocr);
      flow.current = { retake: null, awaitingBack: waiting };
      setRetake(null);
    } else if (waiting && batch.get().some((c) => c.key === waiting)) {
      batch.setPhoto(waiting, 'BACK', blob, ocr);
      flow.current = { retake: null, awaitingBack: null };
      setAwaitingBack(null);
    } else if (batch.get().length < BATCH_MAX) {
      const c = batch.add({ isPublic: defaultPublic });
      batch.setPhoto(c.key, 'FRONT', blob, ocr);
      flow.current = { retake: null, awaitingBack: c.key };
      setAwaitingBack(c.key);
    }
  }

  // Shots are placed one after another, in the order they were taken (a real photo can take a moment).
  const shots = useRef<Promise<void>>(Promise.resolve());

  function shoot() {
    setGalleryMsg(null);
    const r = crop();
    const v = video.current;
    if (!r || full || !v) return;
    // Copies of the framed area, drawn now (at the tap): the photo that is uploaded (≤1600 px), a sharper one
    // that is only read, and a tiny grey one for finding the frame in a real photo.
    const grab = (max: number, quality: number) => new Promise<Blob | null>((resolve) => {
      const k = Math.min(1, max / Math.max(r.sw, r.sh));
      const c = document.createElement('canvas');
      c.width = Math.round(r.sw * k);
      c.height = Math.round(r.sh * k);
      c.getContext('2d')!.drawImage(v, r.sx, r.sy, r.sw, r.sh, 0, 0, c.width, c.height);
      c.toBlob(resolve, 'image/jpeg', quality);
    });
    const big = Math.max(r.sw, r.sh) > OUT_MAX * 1.1;
    const upload = grab(OUT_MAX, 0.9), fromVideo = big ? grab(OCR_MAX, 0.95) : Promise.resolve(null);
    const rc = document.createElement('canvas');
    rc.width = REF_SIZE.w; rc.height = REF_SIZE.h;
    const rg = rc.getContext('2d', { willReadFrequently: true })!;
    rg.drawImage(v, r.sx, r.sy, r.sw, r.sh, 0, 0, rc.width, rc.height);
    const ref = toGrey(rg.getImageData(0, 0, rc.width, rc.height).data, rc.width, rc.height).data;
    const videoW = v.videoWidth, videoH = v.videoHeight;
    shots.current = shots.current.then(async () => {
      const [b, ocr] = await Promise.all([upload, fromVideo]);
      if (!b) return;
      // The copy that is read comes from a real photo when the camera can take one, else from the video.
      const still = await cutFromStill(track.current, ref, videoW, videoH, r);
      place(b, still ?? ocr ?? undefined);
    }).catch(() => undefined);
    setFlashKey((n) => n + 1);
    navigator.vibrate?.(25);
  }

  async function fromGallery(files: FileList | null) {
    setGalleryMsg(null);
    let skipped = 0;
    for (const f of Array.from(files ?? [])) {
      try { place(await shrinkPhoto(f), await shrinkPhoto(f, OCR_MAX)); } catch { skipped++; } // e.g. HEIC on Chrome, or a huge file
    }
    if (skipped) setGalleryMsg(t('batch.galleryFail', { n: skipped }));
  }

  const hint = full ? t('batch.full', { n: BATCH_MAX }) : retake ? t(`batch.retake.${retake.side}`) : t(`batch.tap.${side}`);
  const sheetCard = cards.find((c) => c.key === sheet);

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-black text-white select-none">
      <video ref={video} playsInline muted className="absolute inset-0 size-full object-cover" style={{ transform: `scale(${zoom})` }} />

      {/* top bar */}
      <div className="relative z-10 flex items-center justify-between px-4 pt-[max(12px,env(safe-area-inset-top))] pb-2">
        <Round label={t('batch.close')} onClick={onClose}><X aria-hidden size={20} strokeWidth={1.75} /></Round>
        <div className="flex items-center gap-2 rounded-full bg-black/55 px-4 py-2 text-sm font-medium backdrop-blur">
          <span aria-hidden className={`size-2.5 rounded-full ${!ready ? 'bg-white/40' : sharp ? 'bg-[#34d27b]' : 'bg-[#f5b544]'}`} />
          {!ready ? t('batch.starting') : full ? t('batch.fullShort') : `${t(`side.${side}`)} · ${current}/${BATCH_MAX} · ${sharp ? t('batch.sharp') : t('batch.steady')}`}
        </div>
        <div className="flex gap-2">
          <Round label={t('batch.help')} onClick={tour.start}>?</Round>
          <Round label={t('batch.torch')} onClick={toggleTorch} disabled={!torchOk} active={torch}>{torch ? <Zap aria-hidden size={20} strokeWidth={1.75} fill="currentColor" /> : <ZapOff aria-hidden size={20} strokeWidth={1.75} />}</Round>
        </div>
      </div>

      {/* frame */}
      <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center px-4 py-2">
        <button ref={frame} type="button" onClick={shoot} data-tour="cam-frame" disabled={!ready || full} aria-label={hint}
          className="relative overflow-hidden rounded-[28px] border-2 border-white/85 shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] disabled:border-white/40"
          style={{ aspectRatio: '63 / 88', width: 'min(100%, calc((100dvh - 330px) * 63 / 88))' }}>
          <span key={flashKey} className={flashKey ? 'pointer-events-none absolute inset-0 animate-[shutter_350ms_ease-out_forwards] bg-white' : 'hidden'} />
          <span className="absolute inset-x-6 top-1/2 -translate-y-1/2 text-center text-xl font-bold drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]">
            {camError ?? galleryMsg ?? hint}
          </span>
          {awaitingBack && !retake && (
            <span className="absolute inset-x-0 top-4 flex justify-center">
              <span role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); setAwaitingBack(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); setAwaitingBack(null); } }}
                className="rounded-full bg-black/60 px-4 py-1.5 text-sm font-medium backdrop-blur">{t('batch.skipBack')}</span>
            </span>
          )}
        </button>
        <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
          <div className="pointer-events-auto relative flex items-center" style={{ width: 'min(calc(100% - 32px), calc((100dvh - 330px) * 63 / 88))' }}>
            <div className="mx-auto">
              <Round label={t('batch.zoom')} onClick={() => setZoom(zoom === 1 ? 2 : 1)} size="lg" accent>{zoom}×</Round>
            </div>
            <label className="absolute right-3 grid size-14 cursor-pointer place-items-center rounded-full bg-black/60 text-2xl backdrop-blur" aria-label={t('batch.gallery')}>
              <Images aria-hidden size={22} strokeWidth={1.75} />
              <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { fromGallery(e.target.files); e.target.value = ''; }} />
            </label>
          </div>
        </div>
      </div>

      {/* recent scans */}
      <div data-tour="cam-strip" className="relative z-10 bg-black/70 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="flex items-center justify-between px-5 pt-3">
          <span className="font-medium">{t('batch.recent')}</span>
          <button type="button" onClick={onReview} disabled={!cards.length} data-tour="cam-next" className="font-medium text-[#6cb2ff] disabled:text-white/30">
            {t('batch.next', { n: cards.length })}
          </button>
        </div>
        <div className="flex gap-3 overflow-x-auto px-5 py-3">
          <div className={`grid h-28 w-20 shrink-0 place-items-center rounded-md border-2 border-dashed text-center text-xs ${full ? 'border-white/15 text-white/30' : 'border-white/40 text-white/70'}`}>
            {full ? t('batch.fullShort') : t('batch.nextCard')}
          </div>
          {[...cards].reverse().map((c) => {
            const i = cards.indexOf(c) + 1;
            return (
              <button key={c.key} type="button" onClick={() => setSheet(c.key)} className="relative shrink-0 text-left">
                <div className="h-28 w-20 overflow-hidden rounded-md bg-white/10">
                  {/* Plain <img>: an in-memory photo (object URL). */}
                  {c.photos.FRONT && <img src={c.photos.FRONT.url} alt={`#${i}`} className="size-full object-cover" />}
                </div>
                <span className="absolute top-1 left-1 rounded-md bg-[#0b1f3a]/85 px-1.5 text-[11px] font-bold text-[#8cc4ff]">#{i}</span>
                <span className={`absolute right-1 bottom-1 rounded-md px-1.5 text-[11px] font-bold ${c.photos.BACK ? 'bg-[#123d26]/90 text-[#5ee39a]' : 'bg-black/70 text-white/70'}`}>
                  {c.photos.BACK ? t('batch.both') : t('batch.frontOnly')}
                </span>
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 px-10 pb-3 text-center text-[17px] font-bold">
          <span className="text-white">{t('batch.modeBatch')}</span>
          <Link href="/sell/new" className="text-white/45">{t('batch.modeSingle')}</Link>
        </div>
      </div>

      {/* First visit: an animated walk through one card, front to back to the next. "?" replays it. */}
      <Tour id="camera" open={tour.open} onClose={tour.close} steps={[
        { title: 'tour.cam.1.t', body: 'batch.help1', art: <ArtFrame /> },
        { target: 'cam-frame', title: 'tour.cam.2.t', body: 'tour.cam.2.d', art: <ArtTap /> },
        { target: 'cam-frame', title: 'tour.cam.3.t', body: 'tour.cam.3.d', art: <ArtFlip /> },
        { target: 'cam-strip', title: 'tour.cam.4.t', body: 'batch.help3', vars: { n: BATCH_MAX }, art: <ArtStack /> },
        { target: 'cam-next', title: 'tour.cam.5.t', body: 'batch.help4' },
      ]} />

      {sheetCard && (
        <Sheet onClose={() => setSheet(null)}>
          <h2 className="mb-3 text-lg font-bold">#{cards.indexOf(sheetCard) + 1}</h2>
          <div className="mb-4 flex gap-3">
            {(['FRONT', 'BACK'] as const).map((s) => (
              <div key={s} className="h-32 w-24 overflow-hidden rounded-lg bg-white/10">
                {sheetCard.photos[s] ? <img src={sheetCard.photos[s]!.url} alt={t(`side.${s}`)} className="size-full object-cover" /> : <span className="grid size-full place-items-center text-xs text-white/50">{t(`side.${s}`)}</span>}
              </div>
            ))}
          </div>
          <div className="grid gap-2">
            {(['FRONT', 'BACK'] as const).map((s) => (
              <SheetButton key={s} onClick={() => { setAwaitingBack(null); setRetake({ key: sheetCard.key, side: s }); setSheet(null); }}>
                {sheetCard.photos[s] ? t(`batch.retake.${s}`) : t(`batch.add.${s}`)}
              </SheetButton>
            ))}
            <SheetButton danger onClick={() => { if (awaitingBack === sheetCard.key) setAwaitingBack(null); batch.remove(sheetCard.key); setSheet(null); }}>{t('batch.delete')}</SheetButton>
            <SheetButton onClick={() => setSheet(null)}>{t('confirm.no')}</SheetButton>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function Round({ children, label, onClick, disabled, active, accent, size }: { children: ReactNode; label: string; onClick: () => void; disabled?: boolean; active?: boolean; accent?: boolean; size?: 'lg' }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className={`grid place-items-center rounded-full backdrop-blur disabled:opacity-35 ${size === 'lg' ? 'size-14 text-lg font-bold' : 'size-11 text-lg'} ${active ? 'bg-white text-black' : 'bg-black/55'} ${accent ? 'text-[#8cc4ff] ring-1 ring-[#2f6fd6]' : ''}`}>
      {children}
    </button>
  );
}

function Sheet({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-20 flex items-end bg-black/60" onClick={onClose}>
      <div role="dialog" className="w-full rounded-t-3xl bg-[#16181f] p-5 pb-[max(20px,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  );
}

const SheetButton = ({ children, onClick, danger }: { children: ReactNode; onClick: () => void; danger?: boolean }) => (
  <button type="button" onClick={onClick} className={`w-full rounded-lg bg-white/10 py-3 font-medium ${danger ? 'text-[#ff7b7b]' : ''}`}>{children}</button>
);
