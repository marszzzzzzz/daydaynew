import { beforeEach, describe, expect, it } from 'vitest';
import { batch } from '@/lib/batch';
import { DEFAULT_OCR_LANGS, loadOcrLangs } from '@/lib/ocr';

describe('reading language default', () => {
  it('works the language out when nothing was chosen (and when storage is unavailable)', () => {
    expect(DEFAULT_OCR_LANGS).toBe('auto');
    expect(loadOcrLangs()).toBe('auto'); // no localStorage in this test environment
  });
});

describe('batch.reread (the reading language changed)', () => {
  beforeEach(() => { for (const c of [...batch.get()]) batch.remove(c.key); });

  it('drops our own guesses, keeps what was typed, bumps the generation and clears the readings', () => {
    const c = batch.add({});
    batch.update(c.key, { name: 'Pikachu', number: '025/165', notes: 'my note', auto: { name: 'Pikachu', number: '025/165' }, cardId: 'x', sports: true,
      ocr: { FRONT: { status: 'done', text: 't', lines: [], numbers: [] } } });
    batch.reread(c.key, { language: 'ja', langAuto: false });
    const x = batch.get().find((y) => y.key === c.key)!;
    expect(x.name).toBe('');       // was our guess
    expect(x.number).toBe('');     // was our guess
    expect(x.cardId).toBeNull();   // the suggestion picked from the old name is forgotten
    expect(x.notes).toBe('my note'); // typed by the person: stays
    expect(x.auto).toEqual({});
    expect(x.ocr).toEqual({});
    expect(x.sports).toBe(false);
    expect(x.scanGen).toBe(c.scanGen + 1);
    expect(x.language).toBe('ja');
    expect(x.langAuto).toBe(false);
  });

  it('keeps a name the person edited after the guess', () => {
    const c = batch.add({});
    batch.update(c.key, { name: 'Pikachu V', auto: { name: 'Pikachu' } });
    batch.reread(c.key);
    const x = batch.get().find((y) => y.key === c.key)!;
    expect(x.name).toBe('Pikachu V');
  });

  it('does not touch a category the Poké Ball back chose', () => {
    const c = batch.add({});
    batch.update(c.key, { categoryId: 'poke', auto: { categoryId: 'poke' } });
    batch.reread(c.key);
    const x = batch.get().find((y) => y.key === c.key)!;
    expect(x.categoryId).toBe('poke');
    expect(x.auto.categoryId).toBe('poke');
  });
});
