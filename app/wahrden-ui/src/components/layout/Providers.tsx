'use client';

import type { ReactNode } from 'react';
import { ComfortProvider } from '../../lib/comfort';
import { StoreProvider } from '../../lib/store';
import { ToastProvider } from '../../lib/toast';
import { Guard } from './Guard';

/** Everything the screens share: display settings, notifications, the data store and the sign-in guard. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ComfortProvider>
      <ToastProvider>
        <StoreProvider>
          <Guard>{children}</Guard>
        </StoreProvider>
      </ToastProvider>
    </ComfortProvider>
  );
}
