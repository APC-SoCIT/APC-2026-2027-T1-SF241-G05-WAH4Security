'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BrandMark } from '../components/layout/BrandMark';
import { Alert } from '../components/ui/Feedback';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { Dialog } from '../components/ui/Dialog';
import { TextInput } from '../components/ui/Form';
import { isAdminRole, isCentral } from '../lib/access';
import { ApiError, apiEnabled, describeError, setSampleMode, setToken, signIn, whoAmI } from '../lib/api';
import { endPortalSession, loadPortal } from '../lib/apiSession';
import { USERS, replaceFacilities, roleNames, sampleFacilities } from '../lib/data';
import { setOwnFacility } from '../lib/ownFacility';
import { useNavigate } from '../lib/router';
import { useStore, type Me } from '../lib/store';
import { useToast } from '../lib/toast';
import type { Scope, UserAccount } from '../lib/types';

/** Client answer: three wrong passwords in a row lock sign-in for 1 minute, and each further failed attempt locks it for longer. */
const FAILS_BEFORE_LOCK = 3;
const lockSeconds = (rounds: number) => 60 * 2 ** (rounds - 1);

const TIERS = [
  { label: 'WAHrden core platform', sub: 'Governance and identity authority', icon: 'security' as const },
  { label: 'WAH applications', sub: 'WAHgyu (WAH4Clinic) · WAHter (WAH4Hospital) · future services', icon: 'modules' as const },
  { label: 'Healthcare facilities', sub: 'Rural health units · YAKAP · MCP · ABTC facilities', icon: 'facility' as const },
  { label: 'Healthcare personnel', sub: 'Physicians · nurses · encoders · dentists · more', icon: 'people' as const },
];

/**
 * Centralized SSO entry. Email and password only: the client confirmed WAH has no multi-factor authentication.
 * Three wrong passwords in a row lock sign-in for 1 minute; each later failed attempt locks it for longer.
 * Healthcare personnel cannot use WAHrden: after a correct password they are refused with a notice and signed out again.
 * Nobody picks their scope: the account's role decides it. Super Admin accounts (several, owned by the client)
 * see every system; Administrators see their own; everyone else is refused.
 * PROTOTYPE: no real authentication. Any email and password works; the password "wrong" shows the error state.
 * Demo access skips straight to a role.
 */
/** Prototype lookup: a known demo email gets that account. Otherwise "admin" is a Super Admin account and "facility" an Administrator. */
function accountFor(email: string): UserAccount | null {
  const e = email.trim().toLowerCase();
  const known = USERS.find((u) => u.email.toLowerCase() === e);
  if (known) return known;
  if (e.includes('admin')) return USERS.find((u) => u.roleIds.includes('supervisory')) ?? null;
  if (e.includes('facility')) return USERS.find((u) => u.roleIds.includes('administrator')) ?? null;
  return null;
}

export function Login() {
  const navigate = useNavigate();
  const { dispatch } = useStore();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: boolean }>({});
  const [fails, setFails] = useState(0);
  const [rounds, setRounds] = useState(0);
  const [lockLeft, setLockLeft] = useState(0);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [ticketText, setTicketText] = useState('');
  const [ticketError, setTicketError] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  const [serverError, setServerError] = useState('');
  const [noAccess, setNoAccess] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetError, setResetError] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (lockLeft <= 0) return;
    const id = window.setTimeout(() => setLockLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(id);
  }, [lockLeft]);
  const locked = lockLeft > 0;
  const openReset = () => { setResetEmail(email); setResetError(''); setForgotOpen(true); };
  const resetPrompt = <p style={{ margin: 0 }}>Forgot your password? <Button variant="link" onClick={openReset}>Reset it now</Button></p>;
  const clock = `${Math.floor(lockLeft / 60)}:${String(lockLeft % 60).padStart(2, '0')}`;

  const later = (what: string, fn: () => void) => { setLoading(what); timer.current = window.setTimeout(() => { setLoading(null); fn(); }, 700); };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (locked) return;
    const next: typeof errors = {};
    if (email.trim() === '') next.email = 'Enter your email address.';
    if (password === '') next.password = 'Enter your password.';
    if (Object.keys(next).length === 0 && password === 'wrong') {
      next.form = true;
      const count = fails + 1;
      if (count >= FAILS_BEFORE_LOCK) {
        const r = rounds + 1;
        setRounds(r); setLockLeft(lockSeconds(r)); setFails(FAILS_BEFORE_LOCK - 1);
      } else setFails(count);
    }
    setErrors(next);
    if (apiEnabled) { if (Object.keys(next).length === 0) void apiSignIn(); return; }
    if (Object.keys(next).length === 0) later('credentials', () => { setFails(0); setRounds(0); finish(accountFor(email)); });
  };

  /** Real sign-in: the API checks the password and applies the lockout; the portal then reads who this is and what they may see. */
  const apiSignIn = async () => {
    setLoading('credentials'); setServerError(''); setNoAccess(false);
    try {
      await signIn(email, password);
      const who = await whoAmI();
      if (who.role === 'Personnel') { await endPortalSession(); setNoAccess(true); return; }
      const session = await loadPortal(who);
      dispatch({ type: 'signIn', scope: session.scope, me: session.me, users: session.users, sessions: session.sessions, audit: session.audit, auditCursor: session.auditCursor, modules: session.modules });
      navigate('/');
    } catch (err) {
      setToken(null);
      if (err instanceof ApiError && err.code === 'NoPortalAccess') setNoAccess(true);
      else if (err instanceof ApiError && err.code === 'AccountLocked') setLockLeft(err.retryAfterSeconds ?? 60);
      else if (err instanceof ApiError && err.code === 'InvalidCredentials') setErrors({ form: true });
      else setServerError(describeError(err));
    } finally { setLoading(null); }
  };

  const finish = (user: UserAccount | null, sample = false) => {
    // Only administrators may use WAHrden. Anyone else (healthcare personnel, or an unknown email in the prototype) is refused.
    if (!user || !isAdminRole(user.roleIds)) { if (sample) setSampleMode(false); setNoAccess(true); return; }
    const central = isCentral(user.roleIds);
    const me: Me = { name: user.name, role: roleNames(user.roleIds), roleIds: user.roleIds, email: user.email, canSwitchScope: central };
    const scope: Scope = central ? 'all' : user.group;
    dispatch(sample ? { type: 'signInSample', scope, me } : { type: 'signIn', scope, me });
    navigate('/');
  };

  /** Sample accounts: made-up people. With the server connected this switches the portal to sample mode, so nothing is read from or sent to the server. */
  const demo = (id: string) => later(id, () => {
    const sample = apiEnabled;
    if (sample) {
      setSampleMode(true);
      // A Facility Admin sees their own facility only.
      const who = USERS.find((u) => u.id === id);
      const mine = who && !who.roleIds.includes('supervisory') ? who.facilityId : null;
      setOwnFacility(mine);
      replaceFacilities(sampleFacilities().filter((f) => mine === null || f.id === mine));
    }
    finish(USERS.find((u) => u.id === id) ?? null, sample);
  });

  const sendReset = () => {
    if (resetEmail.trim() === '') { setResetError('Enter the email you use to sign in.'); return; }
    setForgotOpen(false);
    if (apiEnabled) { toast.show('danger', 'Not connected yet', 'Changing a password from here is not connected to the server yet. Send a support ticket instead.'); return; }
    toast.show('success', 'Check your email', 'If that email has an account, we sent a link to change your password.');
  };

  const sendTicket = () => {
    if (ticketText.trim() === '') { setTicketError('Tell us what went wrong so support can help.'); return; }
    setTicketOpen(false); setTicketText('');
    toast.show('success', 'Support ticket sent', 'The support team will reply to the email you gave. Keep it handy.');
  };

  return (
    <div className="wah-login">
      <section className="wah-login__brand" aria-label="About WAHrden">
        <div className="wah-login__brand-head"><BrandMark size={56} />WAHrden</div>
        <p className="wah-caption">Enterprise governance platform</p>
        <p className="wah-login__lede">Secure access gateway for the entire WAH ecosystem.</p>
        <p>WAHrden is the central place for identity, roles and module access. It controls who can open what, where and when across every healthcare facility.</p>
        <ul className="wah-stack wah-stack--tight" style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label="How WAH fits together">
          {TIERS.map((t) => (
            <li key={t.label} className="wah-hierarchy__node">
              <strong>{t.label}</strong><br /><span className="wah-caption">{t.sub}</span>
            </li>
          ))}
        </ul>
        <div>{apiEnabled ? <Chip tone="info" icon="info">Connected to the WAHrden server</Chip> : <Chip tone="info" icon="info">Prototype · no real sign-in happens here</Chip>}</div>
      </section>

      <main className="wah-login__main" id="main">
        <div className="wah-login__panel">
          <Alert tone="warning" title="Authorized access only">This system is monitored and every session is logged. Unauthorized access attempts are recorded and reported.</Alert>

          <form className="wah-login__step" onSubmit={submit} noValidate aria-labelledby="page-title">
              <h1 id="page-title" tabIndex={-1}>Sign in to WAHrden</h1>
              {locked ? (
                <Alert tone="danger" title="Sign-in is paused">
                  Too many wrong passwords. Try again in <strong>{clock}</strong>. Each further failed attempt pauses sign-in for longer.
                  {resetPrompt}
                </Alert>
              ) : noAccess ? (
                <Alert tone="warning" title="No access to WAHrden">
                  WAHrden is for WAH administrators. Healthcare personnel sign in through their WAH app (WAHgyu or WAHter). If you think you should have access, send a support ticket.
                </Alert>
              ) : serverError ? (
                <Alert tone="danger" title="We could not sign you in">{serverError}</Alert>
              ) : errors.form ? (
                <Alert tone="danger" title="Login failed">
                  The username and password you entered is incorrect. {FAILS_BEFORE_LOCK - fails === 1 ? 'One more wrong password pauses sign-in for a while.' : ''}
                  {resetPrompt}
                </Alert>
              ) : null}
              <div className="wah-login__form">
                <TextInput label="Email address" requirement="required" type="email" value={email} autoComplete="username" placeholder="you@wah.gov.ph" error={errors.email}
                  onChange={(v) => { setEmail(v); setErrors({}); setNoAccess(false); }} />
                <TextInput label="Password" requirement="required" value={password} type="password" autoComplete="current-password" error={errors.password}
                  revealable revealed={revealed} onToggleReveal={() => setRevealed((r) => !r)} onChange={(v) => { setPassword(v); setErrors({}); setNoAccess(false); }} />
                <Button type="submit" variant="primary" block disabled={loading !== null || locked}>{loading === 'credentials' ? 'Signing in...' : locked ? `Try again in ${clock}` : 'Sign in'}</Button>
                <Button variant="link" onClick={() => { setTicketError(''); setTicketOpen(true); }}>Cannot sign in? Send a support ticket</Button>
              </div>
            </form>


          <section aria-labelledby="demo-title" className="wah-stack wah-stack--tight">
            <h2 id="demo-title" className="wah-caption">{apiEnabled ? 'Sample data: made-up people, no server, nothing is saved' : 'Prototype demo access (remove before handover)'}</h2>
            <div className="wah-pills">
              <Button disabled={loading !== null} onClick={() => demo('u9')}>View as Super Admin</Button>
              <Button disabled={loading !== null} onClick={() => demo('u4')}>View as Facility Admin</Button>
            </div>
          </section>
        </div>
      </main>

      <Dialog
        open={forgotOpen} onClose={() => setForgotOpen(false)} title="Reset your password"
        actions={<><Button variant="primary" onClick={sendReset}>Send link</Button><Button onClick={() => setForgotOpen(false)}>Cancel</Button></>}
      >
        <p>We will email you a link to change your password. If that does not work, send a support ticket from the sign-in page.</p>
        <TextInput label="Email" requirement="required" type="email" value={resetEmail} error={resetError} autoComplete="email"
          onChange={(v) => { setResetEmail(v); setResetError(''); }} />
      </Dialog>

      <Dialog
        open={ticketOpen} onClose={() => setTicketOpen(false)} title="Send a support ticket"
        actions={<><Button variant="primary" onClick={sendTicket}>Send ticket</Button><Button onClick={() => setTicketOpen(false)}>Cancel</Button></>}
      >
        <p>Use this if resetting your password did not solve it. Tell us the email you sign in with and what happened.</p>
        <TextInput label="What went wrong" requirement="required" value={ticketText} error={ticketError}
          onChange={(v) => { setTicketText(v); setTicketError(''); }} />
      </Dialog>
    </div>
  );
}

/** Core pattern 5: session timeout. Say what happened and how to continue; unsaved work is kept. */
export function SignedOut() {
  const navigate = useNavigate();
  return (
    <div className="wah-login">
      <main className="wah-login__main" id="main">
        <div className="wah-login__panel">
          <h1 id="page-title" tabIndex={-1}>You were signed out</h1>
          <div className="wah-pattern">
            <Chip tone="warning" icon="time">Signed out</Chip>
            <h2>You were signed out to keep records safe</h2>
            <p className="wah-caption">Your unsaved work is kept. Sign in again to carry on.</p>
            <Button variant="primary" onClick={() => navigate('/login')}>Sign in and continue</Button>
          </div>
        </div>
      </main>
    </div>
  );
}
