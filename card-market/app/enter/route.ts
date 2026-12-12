// Leave the EARTH intro: remember that it has been seen, then open the market at /.
import { NextResponse, type NextRequest } from 'next/server';
import { INTRO_COOKIE, INTRO_MAX_AGE } from '@/lib/intro';

export function GET(req: NextRequest) {
  const res = NextResponse.redirect(new URL('/', req.url), 303);
  res.cookies.set(INTRO_COOKIE, '1', {
    path: '/',
    sameSite: 'lax',
    secure: req.nextUrl.protocol === 'https:',
    maxAge: INTRO_MAX_AGE,
  });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
