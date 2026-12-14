import { Suspense } from 'react';
import { Users } from '../../../screens/Users';

export const metadata = { title: 'Identity governance' };

export default function Page() {
  // Users reads ?filter= from the address, which needs a Suspense boundary.
  return <Suspense><Users /></Suspense>;
}
