import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

import pkg from './package.json' with { type: 'json' };

const isProductionEnv = process.env.NEXT_PUBLIC_APP_ENV === 'production';

/**
 * Backend origin used by the `/proxy/*` rewrite: a zero-code alternative to Route Handlers.
 * The browser calls `/proxy/...` on this origin, so CORS never applies.
 */
const API_URL = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');

const nextConfig: NextConfig = {
  agentRules: false,
  reactStrictMode: true,
  output: 'standalone',
  // Preserve the request origin for next-intl rewrites, including loopback IPs.
  skipProxyUrlNormalize: true,
  compress: true,
  poweredByHeader: false,
  experimental: {
    globalNotFound: true,
    optimizePackageImports: [
      'radix-ui',
      '@base-ui/react',
      'framer-motion',
      '@tanstack/react-query',
      'react-day-picker',
      'lucide-react',
    ],
  },
  env: { APP_VERSION: pkg.version },
  async rewrites() {
    return API_URL ? [{ source: '/proxy/:path*', destination: `${API_URL}/:path*` }] : [];
  },
  async headers() {
    const security = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ];
    // Keep non-production environments out of search engines.
    const noindex = isProductionEnv ? [] : [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }];

    return [
      { source: '/:path*', headers: [...security, ...noindex] },
      {
        source: '/draco/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/basis/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/data/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }],
      },
    ];
  },
  images: {
    // Tighten `remotePatterns` to your CDN hosts before going to production.
    remotePatterns: [{ protocol: 'https', hostname: '**' }],
  },
};

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

export default withNextIntl(nextConfig);
