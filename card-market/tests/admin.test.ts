import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminList, isAdmin } from '@/lib/admin';

const mars = { id: 'usr_0a1b2c3d4e5f', name: 'Mars' };

describe('adminList', () => {
  it('reads id: entries and bare usr_ ids', () => {
    const { ids, ignored } = adminList(' id:usr_0a1b2c3d4e5f , usr_admin ,, ');
    expect([...ids]).toEqual(['usr_0a1b2c3d4e5f', 'usr_admin']);
    expect(ignored).toEqual([]);
  });

  it('ignores entries that are names, not ids', () => {
    const { ids, ignored } = adminList('Mars, id:, id:not an id, usr_0a1b2c3d4e5f');
    expect([...ids]).toEqual(['usr_0a1b2c3d4e5f']);
    expect(ignored).toEqual(['Mars', 'id:', 'id:not an id']);
  });

  it('is empty when the variable is empty', () => {
    expect(adminList('').ids.size).toBe(0);
  });
});

describe('isAdmin', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lets in an account whose id is listed', () => {
    expect(isAdmin(mars, 'id:usr_0a1b2c3d4e5f')).toBe(true);
  });

  it('refuses an account whose id is not listed', () => {
    expect(isAdmin(mars, 'id:usr_ffffffffffff')).toBe(false);
  });

  it('refuses nobody signed in', () => {
    expect(isAdmin(null, 'id:usr_0a1b2c3d4e5f')).toBe(false);
  });

  it('no longer lets in an account by its name (regression)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(isAdmin(mars, 'Mars')).toBe(false);
    expect(isAdmin({ id: 'usr_999999999999', name: 'mars' }, 'Mars, usr_0a1b2c3d4e5f')).toBe(false);
  });

  it('warns once about ignored entries, with the count and not the names', async () => {
    vi.resetModules();
    const fresh = await import('@/lib/admin');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fresh.isAdmin(mars, 'Mars, Someone');
    fresh.isAdmin(mars, 'Mars, Someone');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('2 entry(s) ignored');
    expect(String(warn.mock.calls[0][0])).not.toContain('Mars');
  });

  it('does not warn when every entry is an id', async () => {
    vi.resetModules();
    const fresh = await import('@/lib/admin');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fresh.isAdmin(mars, 'id:usr_0a1b2c3d4e5f');
    expect(warn).not.toHaveBeenCalled();
  });
});
