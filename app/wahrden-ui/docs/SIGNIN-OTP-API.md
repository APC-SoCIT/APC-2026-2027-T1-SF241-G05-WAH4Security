# Sign-in one-time code (OTP): what the portal expects from the API

For avfama and the backend. The portal's sign-in already has the code step built (`src/components/kit/OtpStep.tsx`, `src/screens/Login.tsx`, `src/lib/api.ts`). It works against the API as it is today, because the code step only appears when the server asks for it. This page is the contract that makes the server ask.

**Where it comes from.** The paper's UC-ASS-03 (Authenticate User) has an additional-authentication step (4.1 to 4.3) and exception EF-04 (additional authentication unsuccessful). The client's questionnaire (item 15) answers the required authentication method with "email and device authentication", while the client's written answers say WAH has no MFA today. So: email code plus "trust this device", and **off by default until the client confirms it** (see the switch below).

## Switch

`MFA_EMAIL_OTP=off | admins | all`. Default `off`: sign-in behaves exactly as now. `admins` asks for a code from Super Admins and Facility Admins (the only people who can use the portal). Do not email a code to an account that would be refused with `NoPortalAccess`.

## 1. Sign in (changed): `POST /auth/sessions`

Request: `{ "email", "password", "deviceToken"? }`. `deviceToken` is sent only if this browser was trusted before (section 2).

Responses, in the order the server decides:

| Case | Result |
|---|---|
| Wrong password, locked account, not an administrator | The same as today: `401 InvalidCredentials`, `423 AccountLocked` with `retryAfterSeconds`, `403 NoPortalAccess`. The password lockout (3 wrong, 1 minute, doubling) counts password mistakes only. |
| Password right, no code needed (switch off, or `deviceToken` is valid for this user) | The session, as today: `{ token, sessionId, idleExpiresAt, absoluteExpiresAt }`. |
| Password right, code needed | `200` with a challenge and **no session**: `{ "challengeRequired": true, "challengeId": "<opaque>", "maskedEmail": "j***@wah.gov.ph", "expiresAt": "<ISO time>", "resendAvailableAt": "<ISO time>" }`. The server emails the code now. |

## 2. Check the code (new): `POST /auth/sessions/verify`

Request: `{ "challengeId", "code": "123456", "trustDevice": false }`. No bearer token.

Success: the session, exactly as in a normal sign-in, plus `"deviceToken": "<opaque>"` only when `trustDevice` was true. The portal keeps `deviceToken` per email in `localStorage` and sends it on the next sign-in.

Errors (all use the usual `{ "error": "<Code>" }` shape):

| Status | `error` | When | Extra fields |
|---|---|---|---|
| 401 | `InvalidCode` | Wrong code | `attemptsLeft` (number) |
| 401 | `CodeExpired` | Older than `expiresAt` | none; the portal offers "Send a new code" |
| 404 | `ChallengeNotFound` | Unknown, used or cancelled challenge | none; the portal returns to the password step |
| 429 | `TooManyCodeAttempts` | Third wrong code: the challenge is cancelled | none; the portal returns to the password step |
| 423 | `AccountLocked` | The account got locked meanwhile | `retryAfterSeconds` |

## 3. Send a new code (new): `POST /auth/sessions/challenges/{challengeId}/resend`

No body, no bearer token. Success: `{ "expiresAt", "resendAvailableAt" }`. The previous code stops working at once. `429 RateLimited` when called before `resendAvailableAt` or after the fifth resend for one challenge; `404 ChallengeNotFound` as above.

## Rules the portal assumes

- Code: 6 digits from a cryptographic random source, stored only as a hash, single use, valid 5 minutes. The portal shows a countdown from `expiresAt`.
- Wrong guesses: 3 per challenge, then the challenge is cancelled. Resend wait: 30 seconds (`resendAvailableAt`). Resends: at most 5 per challenge. Suggested rate limit on `/verify` and `/resend`: 10 per 5 minutes per address, like the other sign-in routes.
- A session exists only after a correct code. `/auth/me` and everything after sign-in are unchanged.
- Trusted device: `deviceToken` is random (at least 256 bits), stored hashed with the user id, valid 30 days, tied to that user only. Revoke it when the account is Deactivated, when the password changes, and on request by a Super Admin.
- The email carries the code and the time it was asked for, no link, and says to ignore it if the person did not sign in. Reuse the mailer that sends activation links.
- Audit records (success, denied and failure, as for every other action): code sent, code verified, code failed (with the attempt number), code expired, code resent, device trusted, device revoked.
- Not covered: sign-in through the WAH apps (client id and secret). Whether staff get a code there is a later decision.

## What the portal does today without any server change

- Against the current API nothing changes: the server returns a session, so no code step is shown.
- In prototype mode (no API address) every sign-in asks for a code. The screen states the test code, **123456**, because no email is sent. The code lasts 5 minutes, a new one can be requested after 30 seconds, and 3 wrong codes cancel the sign-in.
- The two "View as" sample buttons skip the code on purpose.
- "Trust this device" is remembered in the browser (per email). In prototype mode a trusted email skips the code next time. To see the code step again on the same browser, clear the site's local storage.
