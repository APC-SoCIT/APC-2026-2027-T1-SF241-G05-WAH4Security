import type { NextConfig } from 'next';

/**
 * WAHRDEN_API_URL turns on the real API (for example https://wahrden-api.onrender.com/api/v1). Without it the portal runs on prototype data.
 * NEXT_PUBLIC_WAHRDEN_API_URL is the same setting under the name Next.js exposes to the browser. Either one works, so the value already set on
 * Vercel keeps working. The value is baked in at build time.
 */
const apiUrl = process.env.NEXT_PUBLIC_WAHRDEN_API_URL ?? process.env.WAHRDEN_API_URL ?? '';

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  env: { NEXT_PUBLIC_WAHRDEN_API_URL: apiUrl },
  // The Content-Security-Policy is set per request in src/proxy.ts (it needs a fresh nonce). The rest are fixed headers.
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
      ],
    }];
  },
};

export default config;
