// Content-Security-Policy for every response (next.config.ts headers()). Everything this site uses comes from
// itself: its pages and scripts, card photos and share pictures (through /api and /s/img), the OCR worker and its
// language files (/ocr), the intro's scripts (/vendor). The only other origin is Google Fonts on the intro page.
//
// Scripts: 'unsafe-inline' stays because Next.js writes its page data as inline scripts and the intro page has an
// import map; a nonce would make every page dynamic. What the policy still stops: a script, frame, plugin or
// <base> from any other site, a form or fetch that sends data to another site, an image beacon to another
// site, and this site being framed. 'wasm-unsafe-eval' lets the OCR engine (WebAssembly) start; it allows no
// JavaScript eval.
//
// Preview deployments also allow the Vercel Toolbar (vercel.live); development allows eval for React's dev tools.

type Env = Record<string, string | undefined>;

export function contentSecurityPolicy(env: Env = process.env): string {
  const dev = env.NODE_ENV !== 'production';
  const toolbar = env.VERCEL_ENV === 'preview';
  const tb = (...sources: string[]) => (toolbar ? sources : []);
  const directives: [string, ...string[]][] = [
    ['default-src', "'self'"],
    ['script-src', "'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", ...(dev ? ["'unsafe-eval'"] : []), ...tb('https://vercel.live')],
    ['style-src', "'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', ...tb('https://vercel.live')],
    ['font-src', "'self'", 'data:', 'https://fonts.gstatic.com', ...tb('https://vercel.live', 'https://assets.vercel.com')],
    ['img-src', "'self'", 'data:', 'blob:', ...tb('https://vercel.live', 'https://vercel.com')],
    ['media-src', "'self'", 'blob:'],
    ['connect-src', "'self'", ...tb('https://vercel.live', 'wss://ws-us3.pusher.com')],
    ['worker-src', "'self'", 'blob:'],
    ['frame-src', ...(toolbar ? ['https://vercel.live'] : ["'none'"])],
    ['frame-ancestors', "'none'"],
    ['object-src', "'none'"],
    ['base-uri', "'self'"],
    ['form-action', "'self'"],
    ['manifest-src', "'self'"],
  ];
  if (!dev) directives.push(['upgrade-insecure-requests']);
  return directives.map((d) => d.join(' ')).join('; ');
}
