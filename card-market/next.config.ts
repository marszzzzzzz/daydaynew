import type { NextConfig } from 'next';
import { contentSecurityPolicy } from './lib/csp';
import { INTRO_COOKIE } from './lib/intro';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // This app lives in a sub-folder of another project: don't let Next pick the parent as its root.
  turbopack: { root: process.cwd() },
  outputFileTracingRoot: process.cwd(),
  // The EARTH intro (public/earth.html, one self-contained page) greets a first visit to the home page.
  // Its "Enter the market" and "Skip intro" go to /enter, which sets the intro cookie, and from then on / is the
  // market itself. Client-side navigations (RSC requests) never get the intro; /intro always shows it.
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/', missing: [{ type: 'cookie', key: INTRO_COOKIE }, { type: 'header', key: 'rsc' }], destination: '/earth.html' },
        { source: '/intro', destination: '/earth.html' },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: contentSecurityPolicy() },
        ],
      },
      // The intro's scripts (public/vendor). The version is in the path, so a file never changes under its URL.
      {
        source: '/vendor/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ];
  },
};

export default nextConfig;
