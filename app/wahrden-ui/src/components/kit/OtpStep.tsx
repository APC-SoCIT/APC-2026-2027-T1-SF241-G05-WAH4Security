'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert } from '../ui/Feedback';
import { Button } from '../ui/Button';
import { Checkbox, TextInput } from '../ui/Form';

export const OTP_LENGTH = 6;

interface OtpStepProps {
  /** The email the code went to, partly hidden, for example j***@wah.gov.ph. */
  maskedEmail: string;
  /** When the current code stops working, and when a new one may be asked for (milliseconds since 1970). */
  expiresAt: number;
  resendAt: number;
  busy: boolean;
  /** What the last attempt said, if it failed. */
  error: string;
  /** Prototype only: no email is sent, so the screen tells the tester which code to use. */
  prototypeCode?: string;
  onVerify: (code: string, trustDevice: boolean) => void;
  onResend: () => void;
  onBack: () => void;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Sign-in step 2: the one-time code sent by email. Six digits, a visible countdown, a resend with a short wait, and an optional "trust this device". */
export function OtpStep({ maskedEmail, expiresAt, resendAt, busy, error, prototypeCode, onVerify, onResend, onBack }: OtpStepProps) {
  const [code, setCode] = useState('');
  const [trust, setTrust] = useState(false);
  const [fieldError, setFieldError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const expired = left === 0;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || expired) return;
    if (code.length !== OTP_LENGTH) { setFieldError(`Enter all ${OTP_LENGTH} digits of the code.`); return; }
    onVerify(code, trust);
  };

  return (
    <form className="wah-login__step" onSubmit={submit} noValidate aria-labelledby="otp-title">
      <h1 id="otp-title" ref={heading} tabIndex={-1}>Check your email</h1>
      <p style={{ margin: 0 }}>We sent a {OTP_LENGTH}-digit code to <strong>{maskedEmail}</strong>. Enter it to finish signing in.</p>
      {prototypeCode ? <Alert tone="info" title="Prototype">No email is sent here. Use the code <strong>{prototypeCode}</strong>.</Alert> : null}
      {expired ? <Alert tone="warning" title="This code has expired">Send a new code to continue.</Alert>
        : error ? <Alert tone="danger" title="Code not accepted">{error}</Alert> : null}
      <div className="wah-login__form">
        <TextInput
          label="Sign-in code" requirement="required" value={code} inputMode="numeric" maxLength={OTP_LENGTH} autoComplete="one-time-code"
          hint={expired ? 'The code has expired.' : `The code works for ${clock(left)} more.`} error={fieldError}
          onChange={(v) => { setCode(v.replace(/\D/g, '').slice(0, OTP_LENGTH)); setFieldError(''); }}
        />
        <Checkbox label="Trust this device for 30 days, so I am not asked for a code here again" checked={trust} onChange={setTrust} />
        <Button type="submit" variant="primary" block disabled={busy || expired}>{busy ? 'Checking...' : 'Verify and sign in'}</Button>
        <Button variant="secondary" block disabled={busy || wait > 0} onClick={() => { setCode(''); setFieldError(''); onResend(); }}>
          {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
        </Button>
        <Button variant="link" onClick={onBack}>Use a different account</Button>
      </div>
    </form>
  );
}
