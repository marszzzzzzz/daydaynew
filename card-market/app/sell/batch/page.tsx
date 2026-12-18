'use client';
// Batch scan (spec §10): shoot up to 10 cards front + back in a row, then pick their text, price and save all.
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { BatchCamera } from '@/components/batch/Camera';
import { BatchReview } from '@/components/batch/Review';
import { RequireSignIn } from '@/components/RequireSignIn';
import { Loading } from '@/components/ui';
import { batch, isDone, useBatch, type BatchCard } from '@/lib/batch';
import { sellerReady } from '@/lib/cards';
import { classifyBack, pokemonCategory } from '@/lib/card-backs';
import { useConfig } from '@/lib/hooks';
import { StaleJob, loadOcrLangs, readText, saveOcrLangs, type OcrLangs } from '@/lib/ocr';
import { readPlayerCard } from '@/lib/sports';
import type { Me, PhotoSide } from '@/lib/types';

export default function BatchPage() {
  return <RequireSignIn>{(me) => <Suspense fallback={<Loading />}><Batch me={me} /></Suspense>}</RequireSignIn>;
}

function Batch({ me }: { me: Me }) {
  const router = useRouter();
  const cards = useBatch();
  const [step, setStep] = useState<'camera' | 'review'>(useSearchParams().get('step') === 'review' && batch.get().length ? 'review' : 'camera');
  const config = useConfig();
  const [langs, setLangsState] = useState<OcrLangs>(loadOcrLangs); // English unless the person chose another

  function setLangs(l: OcrLangs) {
    setLangsState(l);
    saveOcrLangs(l);
    // Read every unsaved card again in the new language: older readings still in flight are dropped, and the
    // name and number we had guessed are cleared so the new reading (and the suggestions) replace them.
    for (const c of batch.get()) if (!isDone(c)) batch.reread(c.key);
  }

  // Background OCR: every photo without a reading is queued (one at a time on a shared worker).
  useEffect(() => {
    for (const c of cards) {
      for (const side of ['FRONT', 'BACK'] as PhotoSide[]) {
        const shot = c.photos[side];
        if (!shot || c.ocr[side]) continue;
        batch.update(c.key, (x) => ({ ocr: { ...x.ocr, [side]: { status: 'reading', text: '', lines: [], numbers: [] } } }));
        const gen = c.scanGen;
        // Still wanted: not retaken, not removed, and not read again since (a language change).
        const current = () => { const x = batch.get().find((y) => y.key === c.key); return !!x && x.photos[side] === shot && x.scanGen === gen; };
        // A language the person picked for this card is used for it; otherwise the batch's language.
        const lang: OcrLangs = !c.langAuto && c.language !== 'other' ? c.language : langs;
        // The back is read in the language found on the front (fronts are queued first).
        const hint = () => {
          const x = batch.get().find((y) => y.key === c.key);
          return side === 'BACK' && x?.ocr.FRONT?.status === 'done' ? x.language : null;
        };
        const read = () => readText(shot.ocr ?? shot.blob, lang, { stale: () => !current(), hint }).then((r) => {
          if (!current()) return; // retaken or removed meanwhile
          batch.update(c.key, (x) => {
            const ocr = { ...x.ocr, [side]: { status: 'done' as const, text: r.text, lines: r.lines, numbers: r.numbers, layout: r.layout, title: r.title } };
            // Helpful defaults the user can change: the printed card number, the front's language (until the
            // user picks one) and, on a player card, the name, the number from the top of the back and the
            // publisher + year for the notes. A field is filled only while empty or still holding our own guess.
            const pc = readPlayerCard(ocr.FRONT?.layout, ocr.BACK?.layout);
            // A player card's top-of-back number may replace an earlier guess; any other number only fills a blank.
            // Any other card: the name line of the front, read a second time on its own.
            const title = side === 'FRONT' && !pc.sports ? r.title : '';
            const guess = { number: pc.number ?? (x.number ? '' : r.numbers[0] ?? ''), name: pc.name ?? title, notes: pc.note ?? '' };
            const fill: Partial<BatchCard> = {};
            const auto = { ...x.auto };
            for (const k of ['number', 'name', 'notes'] as const) {
              if (guess[k] && (!x[k] || x[k] === x.auto[k])) { fill[k] = guess[k]; auto[k] = guess[k]; }
            }
            if (fill.name) fill.cardId = null;
            return {
              ocr, ...fill, auto, sports: pc.sports,
              ...(side === 'FRONT' && r.text && x.langAuto ? { language: r.language } : {}),
            };
          });
        }).catch((e) => {
          if (e instanceof StaleJob || !current()) return; // a newer photo has its own job
          batch.update(c.key, (x) => ({ ocr: { ...x.ocr, [side]: { status: 'failed', text: '', lines: [], numbers: [] } } }));
        });
        if (side === 'FRONT') { read(); continue; }
        // The back of a card: a Poké Ball pattern means Pokémon (cheap, no text needed). Such a back has no
        // text worth reading, so it is not read at all: that saves a full reading on every Pokémon card.
        classifyBack(shot.ocr ?? shot.blob).then((m) => {
          if (!current()) return;
          if (m) batch.update(c.key, { backGame: m.game });
          if (m?.game === 'pokemon') batch.update(c.key, (x) => ({ ocr: { ...x.ocr, BACK: { status: 'done', text: '', lines: [], numbers: [], layout: [], title: '' } } }));
          else read();
        });
      }
    }
  }, [cards, langs]);

  // A Poké Ball back picks the Pokémon category, once, for a card that has no category yet.
  useEffect(() => {
    const cat = pokemonCategory(config?.categories);
    if (!cat) return;
    for (const c of cards) {
      if (c.backGame === 'pokemon' && !c.categoryId && c.auto.categoryId === undefined && !isDone(c)) {
        batch.update(c.key, (x) => ({ categoryId: cat.id, auto: { ...x.auto, categoryId: cat.id } }));
      }
    }
  }, [cards, config]);

  // Photos live in memory until saved: warn before the tab is closed or reloaded.
  const unsaved = cards.some((c) => !isDone(c));
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  return step === 'camera'
    ? <BatchCamera defaultPublic={sellerReady(me)} onReview={() => setStep('review')} onClose={() => router.push(cards.length ? '/sell/batch?step=review' : '/sell')} />
    : <BatchReview langs={langs} setLangs={setLangs} onCamera={() => setStep('camera')} />;
}
