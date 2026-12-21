import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorCode, isAuthRoute, originHost, securityLog } from '@/lib/audit';
import { refuseCrossSite } from '@/lib/session';
import { POST } from '@/app/api/[...path]/route';

const SITE = 'https://daydaynew-card-market.vercel.app';
const json = (data: unknown, status: number) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
/** The [security] lines written to console.warn during the test. */
function securityLines() {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  return () => warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[security] '));
}
const event = (line: string) => JSON.parse(line.slice('[security] '.length));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('securityLog', () => {
  it('writes one "[security] {json}" line', () => {
    const lines: string[] = [];
    securityLog({ event: 'auth_failed', route: 'auth/login', status: 401, code: 'BAD_LOGIN' }, (l) => lines.push(l));
    expect(lines).toEqual(['[security] {"event":"auth_failed","route":"auth/login","status":401,"code":"BAD_LOGIN"}']);
  });

  it('keeps an attacker-supplied value on one line', () => {
    const lines: string[] = [];
    securityLog({ event: 'csrf_refused', method: 'POST', path: '/api/me', site: 'cross-site\n[security] fake', origin: null }, (l) => lines.push(l));
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('\n');
  });
});

describe('originHost', () => {
  it('keeps only the host', () => expect(originHost('https://evil.example:8443/x?y=1')).toBe('evil.example:8443'));
  it('is null with no Origin', () => expect(originHost(null)).toBeNull());
  it('says invalid for an Origin that is not a URL ("null" from a sandboxed frame)', () => expect(originHost('null')).toBe('invalid'));
  it('cuts a long host short', () => expect(originHost(`https://${'a'.repeat(300)}.example`)!.length).toBe(100));
});

describe('errorCode', () => {
  it('reads the code and leaves the reply readable', async () => {
    const res = json({ error: 'Wrong name or password', code: 'BAD_LOGIN' }, 401);
    expect(await errorCode(res)).toBe('BAD_LOGIN');
    expect(await res.json()).toEqual({ error: 'Wrong name or password', code: 'BAD_LOGIN' });
  });
  it('is null for a reply that is not JSON', async () => expect(await errorCode(new Response('<html>', { status: 502 }))).toBeNull());
  it('is null when the code is not text', async () => expect(await errorCode(json({ code: 42 }, 400))).toBeNull());
});

describe('isAuthRoute', () => {
  it('is sign-in and password change only', () => {
    expect(['auth/login', 'auth/password', 'auth/register', 'me'].map(isAuthRoute)).toEqual([true, true, false, false]);
  });
});

describe('refuseCrossSite', () => {
  it('lets a same-origin write through without logging', () => {
    const lines = securityLines();
    const req = new NextRequest(`${SITE}/api/me`, { method: 'PATCH', headers: { origin: SITE, host: 'daydaynew-card-market.vercel.app', 'sec-fetch-site': 'same-origin' } });
    expect(refuseCrossSite(req)).toBeNull();
    expect(lines()).toEqual([]);
  });

  it('refuses a cross-site write with 403 and logs where it came from, without the session cookie', async () => {
    const lines = securityLines();
    const req = new NextRequest(`${SITE}/api/real-market/x/offers?ref=1`, {
      method: 'POST',
      headers: { origin: 'https://evil.example', host: 'daydaynew-card-market.vercel.app', 'sec-fetch-site': 'cross-site', cookie: 'cm_session=secret-token' },
    });
    const res = refuseCrossSite(req)!;
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Cross-site request refused', code: 'CSRF' });
    expect(lines().map(event)).toEqual([{ event: 'csrf_refused', method: 'POST', path: '/api/real-market/x/offers', site: 'cross-site', origin: 'evil.example' }]);
    expect(lines().join()).not.toContain('secret-token');
  });
});

describe('the /api proxy logs refused sign-ins', () => {
  const ctx = (sub: string) => ({ params: Promise.resolve({ path: sub.split('/') }) });
  const post = (sub: string, body: unknown) =>
    new NextRequest(`${SITE}/api/${sub}`, {
      method: 'POST',
      headers: { origin: SITE, host: 'daydaynew-card-market.vercel.app', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('logs a wrong password with its code, never the name or password, and still sends the reply on', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'Wrong name or password', code: 'BAD_LOGIN' }, 401)));
    const lines = securityLines();
    const res = await POST(post('auth/login', { name: 'Mars', password: 'hunter2-guess' }), ctx('auth/login'));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Wrong name or password', code: 'BAD_LOGIN' });
    expect(lines().map(event)).toEqual([{ event: 'auth_failed', route: 'auth/login', status: 401, code: 'BAD_LOGIN' }]);
    expect(lines().join()).not.toMatch(/Mars|hunter2/);
  });

  it('logs a locked account (429) and a wrong current password (403 on auth/password)', async () => {
    const lines = securityLines();
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'Too many attempts', code: 'LOCKED' }, 429)));
    await POST(post('auth/login', { name: 'Mars', password: 'x' }), ctx('auth/login'));
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'Your current password is not correct', code: 'WRONG_PASSWORD' }, 403)));
    await POST(post('auth/password', { currentPassword: 'x', password: 'y' }), ctx('auth/password'));
    expect(lines().map((l) => event(l).code)).toEqual(['LOCKED', 'WRONG_PASSWORD']);
  });

  it('logs nothing for a successful sign-in, and keeps the token in the cookie', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ token: 'tok_abc', user: { id: 'usr_1' } }, 200)));
    const lines = securityLines();
    const res = await POST(post('auth/login', { name: 'Mars', password: 'right' }), ctx('auth/login'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: { id: 'usr_1' } });
    expect(res.cookies.get('cm_session')?.value).toBe('tok_abc');
    expect(lines()).toEqual([]);
  });

  it('logs nothing for a refusal that is not about the password (bad input, a taken name at sign-up)', async () => {
    const lines = securityLines();
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'Name is required', code: 'BAD_REQUEST' }, 400)));
    await POST(post('auth/login', {}), ctx('auth/login'));
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'That name is taken', code: 'NAME_TAKEN' }, 409)));
    await POST(post('auth/register', { name: 'Mars' }), ctx('auth/register'));
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'Not signed in', code: 'UNAUTHENTICATED' }, 401)));
    await POST(post('real-cards', {}), ctx('real-cards'));
    expect(lines()).toEqual([]);
  });

  it('refuses and logs a cross-site sign-in attempt before calling Card Pool', async () => {
    const upstream = vi.fn(async () => json({}, 200));
    vi.stubGlobal('fetch', upstream);
    const lines = securityLines();
    const req = new NextRequest(`${SITE}/api/auth/login`, { method: 'POST', headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }, body: '{}' });
    const res = await POST(req, ctx('auth/login'));
    expect(res.status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
    expect(lines().map((l) => event(l).event)).toEqual(['csrf_refused']);
  });
});
