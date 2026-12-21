import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from '@/lib/csp';
import nextConfig from '@/next.config';

/** The policy as { directive: sources[] }. */
const parse = (policy: string) =>
  Object.fromEntries(policy.split('; ').map((d) => { const [name, ...sources] = d.split(' '); return [name, sources]; }));

const production = parse(contentSecurityPolicy({ NODE_ENV: 'production', VERCEL_ENV: 'production' }));
const preview = parse(contentSecurityPolicy({ NODE_ENV: 'production', VERCEL_ENV: 'preview' }));
const dev = parse(contentSecurityPolicy({ NODE_ENV: 'development' }));

describe('contentSecurityPolicy in production', () => {
  it('loads scripts only from this site, with WebAssembly for OCR and no eval', () => {
    expect(production['script-src']).toEqual(["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'"]);
  });

  it('sends data only to this site and shows images only from it (or the page itself)', () => {
    expect(production['connect-src']).toEqual(["'self'"]);
    expect(production['img-src']).toEqual(["'self'", 'data:', 'blob:']);
    expect(production['form-action']).toEqual(["'self'"]);
  });

  it('runs the OCR worker, which tesseract.js starts from a blob: URL', () => {
    expect(production['worker-src']).toEqual(["'self'", 'blob:']);
  });

  it('cannot be framed, embeds no frames or plugins, and keeps <base> on this site', () => {
    expect(production['frame-ancestors']).toEqual(["'none'"]);
    expect(production['frame-src']).toEqual(["'none'"]);
    expect(production['object-src']).toEqual(["'none'"]);
    expect(production['base-uri']).toEqual(["'self'"]);
  });

  it('upgrades any http:// request to https://', () => {
    expect(production).toHaveProperty('upgrade-insecure-requests');
  });

  it('does not allow the Vercel Toolbar', () => {
    expect(contentSecurityPolicy({ NODE_ENV: 'production', VERCEL_ENV: 'production' })).not.toContain('vercel.live');
  });
});

describe('contentSecurityPolicy on a preview deployment', () => {
  it('adds the Vercel Toolbar to the sources it needs, and nothing else changes', () => {
    expect(preview['script-src']).toContain('https://vercel.live');
    expect(preview['connect-src']).toEqual(["'self'", 'https://vercel.live', 'wss://ws-us3.pusher.com']);
    expect(preview['frame-src']).toEqual(['https://vercel.live']);
    expect(preview['frame-ancestors']).toEqual(["'none'"]);
    expect(preview['script-src']).not.toContain("'unsafe-eval'");
  });
});

describe('contentSecurityPolicy in development', () => {
  it("allows eval for React's dev tools and does not force https on localhost", () => {
    expect(dev['script-src']).toContain("'unsafe-eval'");
    expect(dev).not.toHaveProperty('upgrade-insecure-requests');
  });
});

describe('next.config.ts', () => {
  it('sends the policy with every response', async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((r) => r.source === '/:path*')!;
    expect(all.headers.find((h) => h.key === 'Content-Security-Policy')?.value).toBe(contentSecurityPolicy());
  });
});

describe('the intro page (public/earth.html) fits the policy', () => {
  const html = readFileSync(new URL('../public/earth.html', import.meta.url), 'utf8');
  it('every other site it links to is allowed for what it loads (Google Fonts only)', () => {
    const origins = [...new Set([...html.matchAll(/(?:href|src)="(https:\/\/[^/"]+)/g)].map((m) => m[1]))];
    expect(origins.sort()).toEqual(['https://fonts.googleapis.com', 'https://fonts.gstatic.com']);
    expect(production['style-src']).toContain('https://fonts.googleapis.com');
    expect(production['font-src']).toContain('https://fonts.gstatic.com');
  });
});
