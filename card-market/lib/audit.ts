// Security events for Vercel's runtime logs: one line each, "[security] {json}", so searching the logs for
// "[security]" lists them. A line says only what happened, where and with what status: never a name, password,
// token, message text or IP address (Vercel's request log for the same request already has the address).

export type SecurityEvent =
  // Card Pool refused a sign-in or a password change: wrong password (BAD_LOGIN, WRONG_PASSWORD), too many
  // tries (LOCKED) or a suspended account (ACCOUNT_SUSPENDED).
  | { event: 'auth_failed'; route: AuthRoute; status: number; code: string | null }
  // A write that did not come from this site was refused (lib/session.ts refuseCrossSite).
  | { event: 'csrf_refused'; method: string; path: string; site: string | null; origin: string | null };

export function securityLog(e: SecurityEvent, write: (line: string) => void = console.warn) {
  write(`[security] ${JSON.stringify(e)}`);
}

/** The routes whose refusals are logged: sign-in and password change. */
export type AuthRoute = 'auth/login' | 'auth/password';
export const isAuthRoute = (sub: string): sub is AuthRoute => sub === 'auth/login' || sub === 'auth/password';
/** The refusals that count: 401 wrong password, 403 wrong current password or suspended, 429 locked. */
export const AUTH_REFUSED = new Set([401, 403, 429]);

/** The `code` of a Card Pool error reply, read from a copy so the reply itself can still be sent on. */
export async function errorCode(res: Response): Promise<string | null> {
  try {
    const data = (await res.clone().json()) as { code?: unknown };
    return typeof data.code === 'string' ? data.code.slice(0, 40) : null;
  } catch {
    return null;
  }
}

/** Just the host of an Origin header (attacker-supplied, so cut short); null when absent or not a URL. */
export function originHost(origin: string | null): string | null {
  if (!origin) return null;
  try {
    return new URL(origin).host.slice(0, 100) || null;
  } catch {
    return 'invalid';
  }
}
