# WAHrden backend: progress summary

_As of 6 December 2026, branch `feat/uc-ial-01`._

This summary covers what has been built in the PostgreSQL / service layer of WAHrden so far, how it was tested, and what is still open. The API layer (controllers and endpoints) is owned by another developer, so the work since UC-ASS-03 is service-layer only.

## 1. Infrastructure

| Area | Status |
|---|---|
| Database | Neon PostgreSQL 18, project `purple-pond-76180391`. The `dev` branch is used for development; `production` has never been touched by this work. |
| Schema | 8 SQL migrations (node-pg-migrate) with 24 tables. Applied to Neon `dev`, with no pending migrations. |
| Data access | Kysely 0.28, with table types generated from the live schema (`pnpm db:codegen`). |
| Seed data | Participating services WAH4C, WAH4H and WAH4PCE (`pnpm db:seed`). No modules seeded yet: the module list is still to be confirmed. |
| First admin | `pnpm ops:bootstrap-admin` creates the first WAH Central Administrator. The owner runs it themselves; the password is never handled by tooling. |
| Audit | Every use case writes an audit record. Success records go into an `outbox_events` table in the same transaction. Denied and Failure records go to an interim logging sink. MongoDB is not connected yet (`TODO(audit-mongo)`). |
| Security | argon2id for passwords and OTP codes; only token hashes are stored; nothing secret is ever logged or audited (tested). Every use case rejects the wrong actor and fails closed. |
| Repository | https://github.com/avfama/WAHrden. Branch chain: `main` ← `feat/postgres-module` ← `feat/authenticate-user` ← `feat/session-guard` ← `feat/use-cases-2-11` ← `feat/uc-ial-01`. None are merged yet. |

## 2. Use cases built

There is one service method per use case, each with the use-case code in its doc comment (CLAUDE.md section 7).

| Use case | Method (file) | Who may call it | Notes |
|---|---|---|---|
| UC-IAL-01 Create User Account | `createUserAccount` (`src/ial/user-account.service.ts`) | Central Admin; Facility Admin (decision 14) | No password at creation: the person sets it themselves through UC-ASS-02. Duplicate emails are refused case-insensitively. Can be linked to an approved onboarding request. |
| UC-IAL-02 Change User Account Status | `changeUserAccountStatus`, `applyInactivityRule` (`src/ial/account-status.service.ts`) | Central Admin; System job | Deactivating ends all sessions in the same transaction. The daily 51-day job is `pnpm ops:inactivity-job`. |
| UC-IAL-03 Update Own Profile | `updateOwnProfile` (`src/ial/profile.service.ts`) | Service User through WAH4C / WAH4H / WAH4PCE | Only profession, specialty and contact number can be changed. |
| UC-ASS-01 Change Authentication Credential | `changeAuthenticationCredential` (`src/ass/acm/credential.service.ts`) | Service User | Wrong current passwords count toward the lockout. Other sessions are ended. |
| UC-ASS-02 Recover Account Access | `startAccountRecovery`, `completeAccountRecovery` (`src/ass/acm/recovery.service.ts`) | Service User (signed out) | 6-digit hashed OTP. Email/SMS sending is a stub. Also used to set the first password. |
| UC-ASS-03 Authenticate User | `authenticateUser` + `POST /auth/sessions` (`src/ass/acm/authentication.*`) | Service User | The only HTTP endpoint so far. Lockout: 5 failures → 15 minutes. |
| UC-ASS-04 Terminate Active Session | `terminateActiveSession`, `listActiveSessions` (`src/ass/session-administration.service.ts`) | Central Admin | |
| UC-AGA-01 Configure Roles and Permissions | `configureRolesAndPermissions` (`src/aga/ama/access-model.service.ts`) | Central Admin | Also maintains each facility's grantable allowlist. |
| UC-AGA-02 Assign User Access | `assignUserAccess` (`src/aga/ama/access-assignment.service.ts`) | Central Admin; Facility Admin within the allowlist | All-or-nothing. Fulfils approved requests exactly once. |
| UC-AGA-03 Request Facility User Onboarding | `requestFacilityUserOnboarding` (`src/aga/arg/onboarding-request.service.ts`) | Facility Admin (own facility) | Creates nothing; it is only a request. |
| UC-AGA-04 Review Facility User Onboarding Request | `reviewFacilityUserOnboardingRequest` (`src/aga/arg/onboarding-review.service.ts`) | Central Admin | Never applies changes. The decision is only recorded while the request is still Pending. |

**Also built:**
- A global session check and access guard that denies by default.
- The shared use-case runner, which handles the transaction, audit, Denied/Failure handling and rollback.

**Not built yet:**
- UC-AGA-05, UC-AGA-06, UC-AGA-07 (`POST /authorize`)
- UC-FMG-01 to UC-FMG-05
- UC-OSO-01 and UC-OSO-02
- All other API endpoints

### How onboarding fits together

1. The Facility Administrator requests onboarding (UC-AGA-03).
2. A Central Administrator approves it (UC-AGA-04).
3. A Central Administrator creates the account with `sourceRequestId` (UC-IAL-01).
4. A Central Administrator assigns the approved access with `sourceRequestId` (UC-AGA-02). The request is marked fulfilled here, exactly once.
5. The new user sets their own password (UC-ASS-02) and signs in (UC-ASS-03).

## 3. Testing (6 December 2026)

| Check | Result |
|---|---|
| Typecheck | clean |
| Lint | clean |
| Unit tests | 46 passed in 8 suites |
| Integration tests (real PostgreSQL 18) | 122 passed in 14 suites |
| Smoke test against Neon `dev` (`scripts/dev/smoke.ts`) | 39 of 39 steps passed |

**What the integration tests cover for every use case:**
- the main flow
- the wrong actor
- invalid input
- a database failure, which rolls back and is audited as a Failure

**Tests specific to some use cases:**
- every Facility Administrator allowlist rejection, plus cross-facility cases
- reviewer ≠ requester
- a review never creates accounts or access
- two simultaneous reviews: exactly one wins
- fulfilment rules
- no secrets in any audit record

**The smoke test** ran every built use case end to end against Neon `dev`:
- the full onboarding flow, from request to sign-in
- sign-in over HTTP against the running app
- a profile update through a WAH4C session
- password change, session termination, deactivation and the inactivity job

It left marked test data on `dev`: emails ending in `@example.test` and codes starting with `SMOKE-` or `smoke.`. The schema forbids deleting users, facilities and requests, so that data stays.

## 4. Interim choices (marked `TODO` in the code)

- **Password:** at least 12 characters. **Recovery code:** expires in 10 minutes; 5 tries; 3 codes per hour.
- **Email/SMS sending:** a stub that logs only a masked address, never the code.
- **First password:** set by the user through the recovery flow; nobody sets another person's password. Accepted by the project owner as the interim approach on 6 December 2026; still to be confirmed with the lead developers.
- **License number:** set only at account creation; users can't edit it themselves.
- **Own access:** nobody can change their own facility access.
- **Facility Administrators:** can only add access, can't fulfil requests, and can't change administrators' access.
- **Approve and fulfil:** the person who approves a request may also fulfil it.
- **Inactive accounts:** can still sign in.
- **Session token:** returned in the JSON response body.
- **Audit:** Denied and Failure records are only logged until MongoDB is connected.

## 5. Open questions

See CLAUDE.md section 8. These are the ones that block the next steps:

- **C1:** Should the decision value be `Allowed` or `Authorized`? This is needed before UC-AGA-07.
- **C5 / C7:** Which use cases own admin scopes, participating services, modules and service credentials? Today they are managed through ops scripts only.
- **C6:** Where are WAH4C, WAH4H and WAH4PCE app accounts linked? There is no table for this in the ERD.
- **Decision 14 details:**
  - Can Facility Administrators remove access?
  - How do they find people who already have an account without seeing other facilities' data?
- **Inactive accounts:** what should the `Inactive` status actually restrict?
- **Tokens:** how do participating apps receive and validate a session token?
