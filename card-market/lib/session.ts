// Server-only session helpers. The Card Pool bearer token lives in an httpOnly cookie on this
// site, so page scripts never see it; the /api proxy turns it back into an Authorization header.
import { NextResponse, type NextRequest } from 'next/server';
import { originHost, securityLog } from './audit';

export const SESSION_COOKIE = 'cm_session';
const MAX_AGE = 60 * 60 * 24 * 180; // 180 days; the backend session itself does not expire

/** Card Pool backend this app forwards /api/* to (spec §10.2 option b). */
export const UPSTREAM = (process.env.CARD_POOL_API_URL || 'https://daydaynew-card-pool.vercel.app').replace(/\/+$/, '');

export function setSession(res: NextResponse, token: string) {
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: MAX_AGE,
  });
}

export function clearSession(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
}

/**
 * CSRF guard for cookie-authenticated writes: the request must come from this site.
 * Browsers always send Origin on cross-origin and on same-origin non-GET fetches.
 */
export function isSameOrigin(req: NextRequest) {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.get('origin');
  if (!origin) return site === 'same-origin';
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** The 403 for a write that did not come from this site, logged as a security event; null when it did. */
export function refuseCrossSite(req: NextRequest): NextResponse | null {
  if (isSameOrigin(req)) return null;
  securityLog({
    event: 'csrf_refused',
    method: req.method,
    path: req.nextUrl.pathname,
    site: req.headers.get('sec-fetch-site')?.slice(0, 20) ?? null,
    origin: originHost(req.headers.get('origin')),
  });
  return NextResponse.json({ error: 'Cross-site request refused', code: 'CSRF' }, { status: 403 });
}
