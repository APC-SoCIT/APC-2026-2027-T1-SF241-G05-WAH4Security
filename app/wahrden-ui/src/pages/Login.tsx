import { useState, type FormEvent } from 'react';
import { BrandMark } from '../components/layout/BrandMark';
import { Alert } from '../components/ui/Feedback';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { Dialog } from '../components/ui/Dialog';
import { TextInput } from '../components/ui/Form';
import { PortalCard, StepHeader } from '../components/ui/Surface';
import { GROUPS } from '../lib/data';
import { navigate } from '../lib/router';
import { useStore } from '../lib/store';
import { useToast } from '../lib/toast';
import type { Scope } from '../lib/types';

/**
 * Centralized SSO entry. Follows the T5 sign-in reference: brand panel plus two numbered steps.
 * Step 1 is email and password (show password, forgot password, wrong-password error).
 * Step 2 is the two-step code (wireframe: 6-digit code). Step 3 is the portal and facility choice, which happens AFTER sign-in (guideline v1 change).
 * PROTOTYPE: no real authentication. Any email and password works; the password "wrong" shows the error state. Any 6 digits work as the code except 000000.
 */
export function Login() {
  const { dispatch } = useStore();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: boolean }>({});
  const [signedIn, setSignedIn] = useState(false);
  const [verified, setVerified] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [portal, setPortal] = useState<'admin' | 'personnel'>('admin');
  const [scope, setScope] = useState<Scope>('all');
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetError, setResetError] = useState('');

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (email.trim() === '') next.email = 'Enter your email or username.';
    if (password === '') next.password = 'Enter your password.';
    if (Object.keys(next).length === 0 && password === 'wrong') next.form = true;
    setErrors(next);
    if (Object.keys(next).length === 0) setSignedIn(true);
  };

  const verify = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) { setCodeError('Enter the 6-digit code from your authenticator app.'); return; }
    if (code === '000000') { setCodeError('That code is not right. Check the app and try again.'); return; }
    setVerified(true);
  };

  const enter = () => { dispatch({ type: 'signIn', scope }); navigate(portal === 'personnel' ? '/portal' : '/'); };

  const sendReset = () => {
    if (resetEmail.trim() === '') { setResetError('Enter the email you use to sign in.'); return; }
    setForgotOpen(false);
    toast.show('success', 'Check your email', 'If that email has an account, we sent a link to set a new password.');
  };

  const portals: { id: Scope; icon: 'security' | 'home' | 'facility'; title: string; description: string }[] = [
    { id: 'all', icon: 'security', title: 'All WAH groups', description: 'WAH Super Admin · governance across every group' },
    ...GROUPS.map((g) => ({
      id: g.id as Scope, icon: (g.id === 'wah4c' ? 'home' : 'facility') as 'home' | 'facility',
      title: g.name, description: `Group administrator · ${g.system}`,
    })),
  ];

  return (
    <div className="wah-login">
      <section className="wah-login__brand" aria-label="About WAHrden">
        <div className="wah-login__brand-head"><BrandMark size={56} />WAHrden</div>
        <p className="wah-login__lede">One sign-in, the right access, for every WAH system.</p>
        <p>WAHrden confirms who you are, what your role can open, and which modules your facility has turned on.</p>
        <p className="wah-caption">Every sign-in is checked, recorded and protected with a two-step code.</p>
        <div><Chip tone="info" icon="info">Prototype · no real sign-in happens here</Chip></div>
      </section>

      <main className="wah-login__main" id="main">
        <div className="wah-login__panel">
          <h1 id="page-title" tabIndex={-1}>Sign in to WAHrden</h1>

          <form className="wah-login__step" onSubmit={submit} noValidate aria-labelledby="step1">
            <div id="step1"><StepHeader step={1} title="Sign in" /></div>
            {errors.form ? (
              <Alert tone="danger" title="That email or password is not right">Check them and try again, or reset your password.</Alert>
            ) : null}
            <div className="wah-login__form">
              <TextInput label="Email or username" requirement="required" value={email} autoComplete="username" error={errors.email}
                onChange={(v) => { setEmail(v); setErrors({}); }} disabled={signedIn} />
              <TextInput label="Password" requirement="required" value={password} type="password" autoComplete="current-password" error={errors.password}
                revealable revealed={revealed} onToggleReveal={() => setRevealed((r) => !r)} onChange={(v) => { setPassword(v); setErrors({}); }} disabled={signedIn} />
              {signedIn ? (
                <Alert tone="success" title="You are signed in">Now choose where to work.</Alert>
              ) : (
                <>
                  <Button type="submit" variant="primary" block>Sign in</Button>
                  <Button variant="link" onClick={() => { setResetEmail(email); setResetError(''); setForgotOpen(true); }}>Forgot password?</Button>
                </>
              )}
            </div>
          </form>

          <form className={`wah-login__step${signedIn ? '' : ' wah-login__step--locked'}`} onSubmit={verify} noValidate aria-labelledby="step2">
            <div id="step2"><StepHeader step={2} title="Check it is you" /></div>
            {signedIn ? (
              <div className="wah-login__form">
                <TextInput label="6-digit code" requirement="required" value={code} autoComplete="one-time-code" error={codeError}
                  hint="Open your authenticator app and type the code shown for WAHrden." disabled={verified}
                  onChange={(v) => { setCode(v.replace(/\D/g, '').slice(0, 6)); setCodeError(''); }} />
                {verified ? <Alert tone="success" title="Code accepted">Now choose where to work.</Alert> : <Button type="submit" variant="primary" block>Verify</Button>}
              </div>
            ) : (
              <p className="wah-caption">You enter a code from your authenticator app after you sign in.</p>
            )}
          </form>

          <section className={`wah-login__step${verified ? '' : ' wah-login__step--locked'}`} aria-labelledby="step3">
            <div id="step3"><StepHeader step={3} title="Choose where to work" /></div>
            {verified ? (
              <>
                <div className="wah-stack wah-stack--tight" role="radiogroup" aria-label="Where to work">
                  {portals.map((p) => (
                    <PortalCard key={p.id} icon={p.icon} title={p.title} description={p.description} selected={portal === 'admin' && scope === p.id} onSelect={() => { setPortal('admin'); setScope(p.id); }} />
                  ))}
                  <PortalCard icon="person" title="Personnel portal" description="Healthcare personnel · open your assigned apps" selected={portal === 'personnel'} onSelect={() => setPortal('personnel')} />
                </div>
                <Button variant="primary" block onClick={enter}>Open WAHrden</Button>
              </>
            ) : (
              <p className="wah-caption">You choose your WAH group after you sign in.</p>
            )}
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
