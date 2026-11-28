import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BrandMark } from '../components/layout/BrandMark';
import { Alert } from '../components/ui/Feedback';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { Dialog } from '../components/ui/Dialog';
import { Checkbox, TextInput } from '../components/ui/Form';
import { StepHeader } from '../components/ui/Surface';
import { ROLES, USERS } from '../lib/data';
import { navigate } from '../lib/router';
import { DEFAULT_ME, useStore, type Me } from '../lib/store';
import { useToast } from '../lib/toast';
import type { Scope, UserAccount } from '../lib/types';

type Step = 'credentials' | 'code';

const TIERS = [
  { label: 'WAHrden core platform', sub: 'Governance and identity authority', icon: 'security' as const },
  { label: 'WAH applications', sub: 'WAH4Clinic · WAH4Hospital · future services', icon: 'modules' as const },
  { label: 'Healthcare facilities', sub: 'Rural health units · YAKAP · MCP · ABTC facilities', icon: 'facility' as const },
  { label: 'Healthcare personnel', sub: 'Physicians · nurses · encoders · dentists · more', icon: 'people' as const },
];

/**
 * Centralized SSO entry (Midterm Wireframe content, our design system). One step at a time in a single card:
 * 1 email and password, 2 confirm this device. The client's answer is "email and device authentication"; the exact device step is assumed.
 * Nobody picks their scope: the account's role decides it. Supervisory accounts (WAH Central Administrators, several, owned by the client)
 * see every WAH group; Administrators see their own; everyone else goes to the personnel portal.
 * PROTOTYPE: no real authentication. Any email and password works; the password "wrong" shows the error state.
 * Any 6 digits work as the code except 000000. Demo access skips straight to a role.
 */
/** Prototype lookup: a known demo email gets that account. Otherwise "admin" is a Supervisory account and "facility" an Administrator. */
function accountFor(email: string): UserAccount | null {
  const e = email.trim().toLowerCase();
  const known = USERS.find((u) => u.email.toLowerCase() === e);
  if (known) return known;
  if (e.includes('admin')) return USERS.find((u) => u.roleId === 'supervisory') ?? null;
  if (e.includes('facility')) return USERS.find((u) => u.roleId === 'administrator') ?? null;
  return null;
}

export function Login() {
  const { dispatch } = useStore();
  const toast = useToast();
  const [step, setStep] = useState<Step>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [remember, setRemember] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: boolean }>({});
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetError, setResetError] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const later = (what: string, fn: () => void) => { setLoading(what); timer.current = window.setTimeout(() => { setLoading(null); fn(); }, 700); };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (email.trim() === '') next.email = 'Enter your email address.';
    if (password === '') next.password = 'Enter your password.';
    if (Object.keys(next).length === 0 && password === 'wrong') next.form = true;
    setErrors(next);
    if (Object.keys(next).length === 0) later('credentials', () => setStep('code'));
  };

  const verify = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) { setCodeError('Enter the 6-digit code we emailed you.'); return; }
    if (code === '000000') { setCodeError('That code is not right. Check your email and try again.'); return; }
    later('code', () => finish(accountFor(email)));
  };

  const finish = (user: UserAccount | null) => {
    const role = user?.roleId ?? 'personnel';
    const central = role === 'supervisory';
    const me: Me = user
      ? { name: user.name, role: ROLES.find((r) => r.id === user.roleId)?.name ?? 'Personnel', roleId: user.roleId, email: user.email, canSwitchScope: central }
      : { ...DEFAULT_ME, name: email.trim() || 'Healthcare personnel', role: 'Personnel', roleId: 'physician', email: email.trim(), canSwitchScope: false };
    const scope: Scope = central ? 'all' : user?.group ?? 'wah4h';
    dispatch({ type: 'signIn', scope, me });
    navigate(role === 'supervisory' || role === 'administrator' ? '/' : '/portal');
  };

  const demo = (id: string) => later(id, () => finish(USERS.find((u) => u.id === id) ?? null));

  const sendReset = () => {
    if (resetEmail.trim() === '') { setResetError('Enter the email you use to sign in.'); return; }
    setForgotOpen(false);
    toast.show('success', 'Check your email', 'If that email has an account, we sent a link to set a new password.');
  };

  const stepNo = step === 'credentials' ? 1 : 2;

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
        <div><Chip tone="info" icon="info">Prototype · no real sign-in happens here</Chip></div>
      </section>

      <main className="wah-login__main" id="main">
        <div className="wah-login__panel">
          <Alert tone="warning" title="Authorized access only">This system is monitored and every session is logged. Unauthorized access attempts are recorded and reported.</Alert>

          {step === 'credentials' ? (
            <form className="wah-login__step" onSubmit={submit} noValidate aria-labelledby="page-title">
              <h1 id="page-title" tabIndex={-1}>Sign in to WAHrden</h1>
              <StepHeader step={1} title="Enter your credentials" />
              {errors.form ? <Alert tone="danger" title="That email or password is not right">Check them and try again, or reset your password.</Alert> : null}
              <div className="wah-login__form">
                <TextInput label="Email address" requirement="required" type="email" value={email} autoComplete="username" placeholder="you@wah.gov.ph" error={errors.email}
                  onChange={(v) => { setEmail(v); setErrors({}); }} />
                <TextInput label="Password" requirement="required" value={password} type="password" autoComplete="current-password" error={errors.password}
                  revealable revealed={revealed} onToggleReveal={() => setRevealed((r) => !r)} onChange={(v) => { setPassword(v); setErrors({}); }} />
                <Checkbox label="Remember this device" checked={remember} onChange={setRemember} />
                <Button type="submit" variant="primary" block disabled={loading !== null}>{loading === 'credentials' ? 'Signing in...' : 'Sign in'}</Button>
                <Button variant="link" onClick={() => { setResetEmail(email); setResetError(''); setForgotOpen(true); }}>Forgot password?</Button>
              </div>
            </form>
          ) : null}

          {step === 'code' ? (
            <form className="wah-login__step" onSubmit={verify} noValidate aria-labelledby="page-title">
              <h1 id="page-title" tabIndex={-1}>Confirm this device</h1>
              <StepHeader step={2} title="Enter your code" />
              <div className="wah-login__form">
                <TextInput label="6-digit code" requirement="required" value={code} autoComplete="one-time-code" error={codeError} placeholder="000000"
                  hint={`We sent a 6-digit code to ${email.trim() || 'your email'}. Enter it to confirm this device.`}
                  onChange={(v) => { setCode(v.replace(/\D/g, '').slice(0, 6)); setCodeError(''); }} />
                <Button type="submit" variant="primary" block disabled={loading !== null}>{loading === 'code' ? 'Verifying...' : 'Verify and continue'}</Button>
                <Button variant="link" onClick={() => { setStep('credentials'); setCode(''); setCodeError(''); }}>Back to sign in</Button>
              </div>
            </form>
          ) : null}

          <p className="wah-caption" aria-live="polite">Step {stepNo} of 2</p>

          <section aria-labelledby="demo-title" className="wah-stack wah-stack--tight">
            <h2 id="demo-title" className="wah-caption">Prototype demo access (remove before handover)</h2>
            <div className="wah-pills">
              <Button size="compact" disabled={loading !== null} onClick={() => demo('u9')}>Super Admin (Supervisory)</Button>
              <Button size="compact" disabled={loading !== null} onClick={() => demo('u4')}>Facility Admin (Administrator)</Button>
              <Button size="compact" disabled={loading !== null} onClick={() => demo('u1')}>Personnel (Physician)</Button>
            </div>
          </section>
        </div>
      </main>

      <Dialog
        open={forgotOpen} onClose={() => setForgotOpen(false)} title="Reset your password"
        actions={<><Button variant="primary" onClick={sendReset}>Send reset link</Button><Button onClick={() => setForgotOpen(false)}>Cancel</Button></>}
      >
        <p>We will email you a link to set a new password. If you also need to verify your email, the link does that too.</p>
        <TextInput label="Email" requirement="required" type="email" value={resetEmail} error={resetError} autoComplete="email"
          onChange={(v) => { setResetEmail(v); setResetError(''); }} />
      </Dialog>
    </div>
  );
}

/** Core pattern 5: session timeout. Say what happened and how to continue; unsaved work is kept. */
export function SignedOut() {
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
