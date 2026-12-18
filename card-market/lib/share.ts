// Server-only: share links. A link carries a small, signed summary of the card (name, price, tags…) so the
// public preview page and the link-preview image can show it without any account, and nobody can make our
// domain show a card or price that isn't real. The summary is taken from Card Pool on the server when the
// link is made, never from the browser.
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface SharePayload {
  v: 1;
  id: string;
  n: string; // name
  d: string; // set · number · grade
  p: number | null; // asking price
  c: string; // currency
  s: string; // seller name
  cat: string; // category name
  g: string[]; // tags (preset codes or custom text)
  sn: string; // serial number (限號)
  l: boolean; // listed in the market when shared
  ci?: string; // category id (picks the share background)
  ph?: string; // store key of the public copy of the cover photo (lib/store.ts)
}

// Only SHARE_SECRET signs links. There is deliberately no fallback to another secret: every share link is
// public, so its signature would let anyone test guesses of that secret offline. Without SHARE_SECRET,
// production makes no links and accepts none.
export function shareSecret(env: Record<string, string | undefined> = process.env): string | null {
  if (env.SHARE_SECRET) return env.SHARE_SECRET;
  return env.NODE_ENV === 'production' ? null : 'dev-only-share-secret';
}
const secret = () => shareSecret();

const b64 = (b: Buffer) => b.toString('base64url');
const mac = (key: string, data: string) => createHmac('sha256', key).update(data).digest().subarray(0, 18);

/** The `t` parameter of a share link, or null when no signing secret is set up. */
export function signShare(p: SharePayload): string | null {
  const key = secret();
  if (!key) return null;
  const body = b64(Buffer.from(JSON.stringify(p)));
  return `${body}.${b64(mac(key, body))}`;
}

/** The card summary inside a share link, if it is genuine and belongs to this card id. */
export function readShare(token: string | null | undefined, id: string): SharePayload | null {
  const key = secret();
  if (!key || !token || token.length > 4000) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = mac(key, body), got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SharePayload;
    return p.v === 1 && p.id === id ? p : null;
  } catch {
    return null;
  }
}
