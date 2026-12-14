import { NextResponse, type NextRequest } from 'next/server';

/**
 * Sets the Content-Security-Policy for every page with a fresh nonce, so Next.js can run its own scripts
 * without allowing any other inline script. Scripts: only ours (same origin) and those carrying this nonce.
 * Network calls: only this site and the WAHrden API on Render.
 */
export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV !== 'production';
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src 'self' https://*.onrender.com${dev ? ' ws://localhost:* http://localhost:*' : ''}`,
  ].join('; ');

  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  // Pages only: skip static files and Next.js internals.
  matcher: [{ source: '/((?!_next/static|_next/image|favicon|apple-touch-icon|logo).*)', missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }] }],
};
