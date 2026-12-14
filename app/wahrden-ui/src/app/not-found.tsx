import Link from 'next/link';

export const metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <div className="wah-stack">
      <h1 id="page-title" tabIndex={-1}>We could not find that page</h1>
      <p className="wah-caption">The link may be old. Go back to the overview to continue.</p>
      <Link className="wah-btn wah-btn--primary" href="/">Go to the overview</Link>
    </div>
  );
}
