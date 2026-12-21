// Sign out on this device: drop the session cookie.
import { NextResponse, type NextRequest } from 'next/server';
import { clearSession, refuseCrossSite } from '@/lib/session';

export async function DELETE(req: NextRequest) {
  const refused = refuseCrossSite(req);
  if (refused) return refused;
  const res = NextResponse.json({ ok: true });
  clearSession(res);
  return res;
}
