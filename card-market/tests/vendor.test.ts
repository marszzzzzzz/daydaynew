import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import nextConfig from '@/next.config';

const pub = (p: string) => fileURLToPath(new URL(`../public${p}`, import.meta.url));
const html = readFileSync(pub('/earth.html'), 'utf8');

describe('EARTH intro scripts', () => {
  it('loads no script from another site (it shares an origin with the signed-in API)', () => {
    const external = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]).filter((s) => !s.startsWith('/'));
    expect(external).toEqual([]);
    expect(html).not.toMatch(/cdn\.jsdelivr\.net|unpkg\.com/);
  });

  it('points every script, preload and import map entry at a file in public/vendor', () => {
    const paths = [
      ...[...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]),
      ...[...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]),
    ];
    const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)![1]).imports as Record<string, string>;
    expect(paths.length).toBeGreaterThan(0);
    for (const p of [...paths, map.three]) expect(existsSync(pub(p)), p).toBe(true);
    for (const m of html.matchAll(/from 'three\/addons\/([^']+)'/g)) expect(existsSync(pub(`${map['three/addons/']}${m[1]}`)), m[1]).toBe(true);
  });

  it('serves /vendor with a long cache (the version is in the path)', async () => {
    const rules = await nextConfig.headers!();
    const vendor = rules.find((r) => r.source === '/vendor/:path*');
    expect(vendor?.headers).toContainEqual({ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' });
  });
});
