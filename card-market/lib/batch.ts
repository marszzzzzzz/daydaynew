// Batch capture state (spec §10): up to 10 cards, each a front and an optional back photo, the OCR text of
// both, the fields the user picks, and how far saving got. Kept in a module-level store so it survives moving
// between the camera, the review screen and other pages; photos stay in memory until they are saved.
'use client';
import { useSyncExternalStore } from 'react';
import type { BackGame } from './card-backs';
import { resetOcrLanguage, type OcrLine } from './ocr';
import type { CardLanguage, Condition, PhotoSide } from './types';

export const BATCH_MAX = 10;

/** `blob` is the photo that is uploaded; `ocr`, when present, a larger copy that is only read on the device. */
export interface Shot { blob: Blob; url: string; ocr?: Blob }
export type OcrState = { status: 'idle' | 'reading' | 'done' | 'failed'; text: string; lines: string[]; numbers: string[]; layout?: OcrLine[]; title?: string };

export interface BatchCard {
  key: string;
  photos: Partial<Record<PhotoSide, Shot>>;
  ocr: Partial<Record<PhotoSide, OcrState>>;
  name: string; cardId: string | null; categoryId: string; setName: string; number: string;
  language: CardLanguage; langAuto: boolean; condition: Condition; grade: string;
  quantity: string; asking: string; cost: string; listed: string; isPublic: boolean;
  tags: string[]; serial: string; notes: string; // see lib/meta.ts
  // Values the scan filled in by itself: a later, better reading may replace them; anything typed stays.
  // `categoryId` is here when the back of the card (a Poké Ball) chose it; that is tried only once.
  auto: Partial<Record<'name' | 'number' | 'notes' | 'categoryId', string>>; sports: boolean;
  /** Goes up each time the photos are read again, so an older reading that finishes late is thrown away. */
  scanGen: number;
  /** The game the back of the card shows (a Poké Ball back is Pokémon), once looked at. */
  backGame: BackGame | null;
  // Saving: the record id once created, which photos are up, the market switch, and the last error.
  savedId: string | null; uploaded: Partial<Record<PhotoSide, boolean>>; listedDone: boolean; error: string | null;
}

let cards: BatchCard[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
let seq = 0;

export const batch = {
  get: () => cards,
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
  add(defaults: Partial<BatchCard>): BatchCard {
    if (!cards.length) resetOcrLanguage(); // a new batch: don't assume the last batch's language
    const c: BatchCard = {
      key: `c${++seq}`, photos: {}, ocr: {}, name: '', cardId: null, categoryId: '', setName: '', number: '',
      language: 'en', langAuto: true, condition: 'NEAR_MINT', grade: '', quantity: '1', asking: '', cost: '', listed: '1', isPublic: false, tags: [], serial: '', notes: '', auto: {}, sports: false, scanGen: 0, backGame: null,
      savedId: null, uploaded: {}, listedDone: false, error: null, ...defaults,
    };
    cards = [...cards, c];
    emit();
    return c;
  },
  update(key: string, patch: Partial<BatchCard> | ((c: BatchCard) => Partial<BatchCard>)) {
    cards = cards.map((c) => (c.key === key ? { ...c, ...(typeof patch === 'function' ? patch(c) : patch) } : c));
    emit();
  },
  setPhoto(key: string, side: PhotoSide, blob: Blob, ocr?: Blob) {
    const c = cards.find((x) => x.key === key);
    if (!c) return;
    const old = c.photos[side];
    if (old) URL.revokeObjectURL(old.url);
    batch.update(key, (x) => ({ photos: { ...x.photos, [side]: { blob, url: URL.createObjectURL(blob), ocr } }, ocr: { ...x.ocr, [side]: undefined }, uploaded: { ...x.uploaded, [side]: false }, ...(side === 'BACK' ? { backGame: null } : {}) }));
  },
  /**
   * Read a card's photos again (the reading language changed). Our own earlier guesses (name, number, notes)
   * are dropped so the new reading can fill them and the suggestions are looked up again; anything the person
   * typed stays. `patch` is applied in the same step (for example the card's language).
   */
  reread(key: string, patch: Partial<BatchCard> = {}) {
    batch.update(key, (x) => {
      const auto = { ...x.auto };
      const fill: Partial<BatchCard> = { ...patch, ocr: {}, scanGen: x.scanGen + 1, sports: false };
      for (const k of ['name', 'number', 'notes'] as const) {
        if (auto[k] !== undefined && x[k] === auto[k]) { fill[k] = ''; delete auto[k]; }
      }
      if (fill.name === '') fill.cardId = null;
      fill.auto = auto;
      return fill;
    });
  },
  remove(key: string) {
    const c = cards.find((x) => x.key === key);
    Object.values(c?.photos ?? {}).forEach((s) => s && URL.revokeObjectURL(s.url));
    cards = cards.filter((x) => x.key !== key);
    emit();
  },
  /** Drop the cards that are fully saved (their photos are on the server now). */
  clearSaved() {
    cards.filter(isDone).forEach((c) => Object.values(c.photos).forEach((s) => s && URL.revokeObjectURL(s.url)));
    cards = cards.filter((c) => !isDone(c));
    emit();
  },
};

/** Saved completely: record created, every photo uploaded, listing switched if asked. */
export const isDone = (c: BatchCard) =>
  !!c.savedId && (Object.keys(c.photos) as PhotoSide[]).every((s) => c.uploaded[s]) && (!c.isPublic || c.listedDone);

export function useBatch() {
  return useSyncExternalStore(batch.subscribe, batch.get, () => cards);
}
