import express from 'express';
import type { AddressInfo } from 'node:net';
import { clientIp } from './caller';

/**
 * How the client address is resolved behind Render, as measured on 8 Dec 2026: Cloudflare appends
 * the client, Render's edge appends the Cloudflare address, and an internal proxy appends a private
 * address; the app's socket peer is a local proxy. Anything the client wrote itself comes first.
 */
describe('client address behind proxies (TRUST_PROXY_HOPS)', () => {
  const resolve = async (hops: number, xff: string) => {
    const app = express();
    app.set('trust proxy', hops);
    app.get('/', (req, res) => void res.json({ ip: clientIp(req) }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/`, { headers: { 'x-forwarded-for': xff } });
      return ((await res.json()) as { ip: string }).ip;
    } finally {
      server.close();
    }
  };
  const RENDER_CHAIN = (client: string, spoofed: string[] = []) => [...spoofed, client, '104.16.0.1', '10.0.0.5'].join(', ');

  it('with 3 hops (Render) finds the real client, whatever the client puts in X-Forwarded-For', async () => {
    expect(await resolve(3, RENDER_CHAIN('198.51.100.20'))).toBe('198.51.100.20');
    expect(await resolve(3, RENDER_CHAIN('198.51.100.20', ['203.0.113.1']))).toBe('198.51.100.20');
    expect(await resolve(3, RENDER_CHAIN('198.51.100.20', ['203.0.113.1', '203.0.113.2']))).toBe('198.51.100.20');
  });

  it('with too few hops on Render every request would look like a proxy (the bug this fixes)', async () => {
    expect(await resolve(1, RENDER_CHAIN('198.51.100.20'))).toBe('10.0.0.5');
  });

  it('without trusted proxies uses the socket peer and ignores the header', async () => {
    expect(await resolve(0, '203.0.113.1')).toBe('127.0.0.1');
  });
});
