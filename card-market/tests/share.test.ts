import { afterEach, describe, expect, it, vi } from 'vitest';
import { readShare, shareSecret, signShare, type SharePayload } from '@/lib/share';

const card: SharePayload = {
  v: 1, id: 'rc_1', n: 'Pikachu', d: 'Base · 58/102', p: 120, c: 'HKD', s: 'Mars', cat: 'Pokémon', g: ['AUTO'], sn: '', l: true,
};

describe('shareSecret', () => {
  it('uses SHARE_SECRET when it is set', () => {
    expect(shareSecret({ SHARE_SECRET: 'k1', NODE_ENV: 'production' })).toBe('k1');
  });

  it('never falls back to the admin password in production (regression)', () => {
    expect(shareSecret({ CARD_POOL_ADMIN_PASSWORD: 'admin-pw', NODE_ENV: 'production' })).toBeNull();
  });

  it('never falls back to the admin password outside production either', () => {
    expect(shareSecret({ CARD_POOL_ADMIN_PASSWORD: 'admin-pw', NODE_ENV: 'development' })).toBe('dev-only-share-secret');
  });

  it('treats an empty SHARE_SECRET as missing', () => {
    expect(shareSecret({ SHARE_SECRET: '', NODE_ENV: 'production' })).toBeNull();
  });
});

describe('signShare / readShare', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('reads back a link it signed', () => {
    vi.stubEnv('SHARE_SECRET', 'test-secret');
    const t = signShare(card)!;
    expect(readShare(t, 'rc_1')).toEqual(card);
  });

  it('rejects a link signed with another key', () => {
    vi.stubEnv('SHARE_SECRET', 'old-secret');
    const t = signShare(card)!;
    vi.stubEnv('SHARE_SECRET', 'new-secret');
    expect(readShare(t, 'rc_1')).toBeNull();
  });

  it('rejects a changed summary', () => {
    vi.stubEnv('SHARE_SECRET', 'test-secret');
    const [, sig] = signShare(card)!.split('.');
    const forged = Buffer.from(JSON.stringify({ ...card, p: 1 })).toString('base64url');
    expect(readShare(`${forged}.${sig}`, 'rc_1')).toBeNull();
  });

  it('rejects a link used for another card id', () => {
    vi.stubEnv('SHARE_SECRET', 'test-secret');
    expect(readShare(signShare(card), 'rc_2')).toBeNull();
  });

  it('makes and accepts no links in production without SHARE_SECRET, even with the admin password set', () => {
    vi.stubEnv('SHARE_SECRET', 'test-secret');
    const t = signShare(card)!;
    vi.stubEnv('SHARE_SECRET', '');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CARD_POOL_ADMIN_PASSWORD', 'admin-pw');
    expect(signShare(card)).toBeNull();
    expect(readShare(t, 'rc_1')).toBeNull();
  });

  it('rejects empty, malformed and oversized tokens', () => {
    vi.stubEnv('SHARE_SECRET', 'test-secret');
    expect(readShare(null, 'rc_1')).toBeNull();
    expect(readShare('no-dot', 'rc_1')).toBeNull();
    expect(readShare(`${'a'.repeat(4001)}.b`, 'rc_1')).toBeNull();
  });
});
