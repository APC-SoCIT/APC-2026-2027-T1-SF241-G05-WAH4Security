import Link from 'next/link';

export function NoAccess() {
  return (
    <div className="wah-stack">
      <h1 id="page-title" tabIndex={-1}>You do not have access to this page</h1>
      <p className="wah-caption">Your role can open the people, facilities, sessions and audit log of your own group. Decisions about approvals, modules, roles and reports are made by a Super Admin.</p>
      <Link className="wah-btn wah-btn--primary" href="/">Go to the overview</Link>
    </div>
  );
}
