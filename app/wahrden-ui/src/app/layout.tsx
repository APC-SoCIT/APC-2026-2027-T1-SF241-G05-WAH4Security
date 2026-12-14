import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { Providers } from '../components/layout/Providers';
import '../styles/index.css';

export const metadata: Metadata = {
  title: { default: 'WAHrden', template: '%s · WAHrden' },
  description: 'WAHrden (WAH4Security): centralized identity, SSO, RBAC and module governance for the WAH systems.',
  icons: {
    icon: [{ url: '/favicon-32.png', sizes: '32x32', type: 'image/png' }, { url: '/favicon-64.png', sizes: '64x64', type: 'image/png' }],
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#6d28d9' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Pages are built per request so the Content-Security-Policy nonce from src/proxy.ts reaches Next.js's own scripts.
  await connection();
  return (
    <html lang="en" data-text-size="default" data-font="standard" data-contrast="standard" data-density="roomy" data-scrollbars="always" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
