import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/enter/route';
import { INTRO_COOKIE, INTRO_MAX_AGE } from '@/lib/intro';
import nextConfig from '@/next.config';

describe('GET /enter', () => {
  it('remembers the intro was seen and opens the market', () => {
    const res = GET(new NextRequest('https://market.example/enter'));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://market.example/');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const c = res.cookies.get(INTRO_COOKIE);
    expect(c?.value).toBe('1');
    expect(c?.path).toBe('/');
    expect(c?.sameSite).toBe('lax');
    expect(c?.maxAge).toBe(INTRO_MAX_AGE);
    expect(c?.httpOnly).toBeFalsy(); // the intro page reads nothing from it, but nothing needs it hidden either
    expect(c?.secure).toBe(true);
  });

  it('leaves Secure off over plain http (local dev), or the browser would drop the cookie', () => {
    const res = GET(new NextRequest('http://localhost:3000/enter'));
    expect(res.headers.get('location')).toBe('http://localhost:3000/');
    expect(res.cookies.get(INTRO_COOKIE)?.secure).toBe(false);
  });

  it('ignores any query string and always lands on /', () => {
    const res = GET(new NextRequest('https://market.example/enter?next=https://evil.example/'));
    expect(res.headers.get('location')).toBe('https://market.example/');
  });
});

describe('intro rewrites', () => {
  async function beforeFiles() {
    const r = await nextConfig.rewrites!();
    if (Array.isArray(r)) throw new Error('expected { beforeFiles, afterFiles, fallback }');
    return r.beforeFiles ?? [];
  }

  it('serves the intro at / only without the cookie, and never to client-side navigations', async () => {
    const home = (await beforeFiles()).find((x) => x.source === '/');
    expect(home?.destination).toBe('/earth.html');
    expect(home?.missing).toEqual([
      { type: 'cookie', key: INTRO_COOKIE },
      { type: 'header', key: 'rsc' },
    ]);
  });

  it('always serves the intro at /intro', async () => {
    const intro = (await beforeFiles()).find((x) => x.source === '/intro');
    expect(intro).toEqual({ source: '/intro', destination: '/earth.html' });
  });
});
