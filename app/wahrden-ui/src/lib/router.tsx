'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/** The current page path, for example /access/users. */
export function usePath(): string {
  return usePathname() ?? '/';
}

/** Goes to another page without a full reload. */
export function useNavigate(): (path: string) => void {
  const router = useRouter();
  return (path: string) => router.push(path);
}

/** The query string of the current page, for example ?filter=no-recovery. Needs a Suspense boundary around the page that calls it. */
export function useQuery(): URLSearchParams {
  return useSearchParams();
}
