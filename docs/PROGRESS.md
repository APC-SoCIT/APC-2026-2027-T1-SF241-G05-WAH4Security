# WAHrden backend: progress summary

_Last updated 6 December 2026, 14:50 PHT, branch `feat/remaining-use-cases`. Covers work up to 14:13 PHT._

All times in this report are Philippine time (PHT, UTC+8), taken from the commit times in git and, for database changes, from the Neon `dev` records. The migration times are stored in UTC on Neon (`pgmigrations.run_on`) and are converted here.

This summary covers what has been built in the PostgreSQL / service layer of WAHrden so far, how it was tested, and what is still open. The API layer (controllers and endpoints) is owned by another developer, so the work since UC-ASS-03 is service-layer only.

## 1. Infrastructure

| Area | Status |
|---|---|
| Database | Neon PostgreSQL 18, project `purple-pond-76180391`. The `dev` branch is used for development; `production` has never been touched by this work. |
| Schema | 9 SQL migrations (node-pg-migrate) with 24 tables. Migration 9 adds Philippine address fields to `facilities`. Applied to Neon `dev`, with no pending migrations. |
| Data access | Kysely 0.28, with table types generated from the live schema (`pnpm db:codegen`). |
| Seed data | Participating services WAH4C, WAH4H and WAH4PCE (`pnpm db:seed`). No modules seeded yet: the module list is still to be confirmed. Dev only: 10 fictional Metro Manila demo facilities (`DEMO-…`, `pnpm db:seed:dev-facilities`), loaded on `dev` through UC-FMG-01. |
| First admin | `pnpm ops:bootstrap-admin` creates the first WAH Central Administrator. The owner runs it themselves; the password is never handled by tooling. |
| Audit | Every use case writes an audit record. Success records go into an `outbox_events` table in the same transaction. Denied and Failure records, and every UC-AGA-07 decision, go to an interim logging sink. MongoDB is not connected yet (`TODO(audit-mongo)`). |
| Security | argon2id for passwords and OTP codes; only token hashes are stored; nothing secret is ever logged or audited (tested). Every use case rejects the wrong actor and fails closed. |
| Service credentials | Participating apps authenticate with a client id and secret; only an argon2id hash of the secret is stored. `pnpm ops:issue-service-credential <CODE>` issues one and shows the secret once (C7: ops only). |
| Repository | https://github.com/avfama/WAHrden. Branch chain: `main` ← `feat/postgres-module` ← `feat/authenticate-user` ← `feat/session-guard` ← `feat/use-cases-2-11` ← `feat/uc-ial-01` ← `docs/diagrams` ← `feat/remaining-use-cases`. None are merged yet. |

## 2. Use cases built

There is one service method per use case, each with the use-case code in its doc comment (CLAUDE.md section 7).

| Use case | Done (PHT) | Method (file) | Who may call it | Notes |
|---|---|---|---|---|
| UC-IAL-01 Create User Account | 6 Dec 13:26 | `createUserAccount` (`src/ial/user-account.service.ts`) | Central Admin; Facility Admin (decision 14) | No password at creation: the person sets it themselves through UC-ASS-02. Duplicate emails are refused case-insensitively. Can be linked to an approved onboarding request. |
| UC-IAL-02 Change User Account Status | 6 Dec 12:59 | `changeUserAccountStatus`, `applyInactivityRule` (`src/ial/account-status.service.ts`) | Central Admin; System job | Deactivating ends all sessions in the same transaction. The daily 51-day job is `pnpm ops:inactivity-job`. |
| UC-IAL-03 Update Own Profile | 6 Dec 13:05 | `updateOwnProfile` (`src/ial/profile.service.ts`) | Service User through WAH4C / WAH4H / WAH4PCE | Only profession, specialty and contact number can be changed. |
| UC-ASS-01 Change Authentication Credential | 6 Dec 13:01 | `changeAuthenticationCredential` (`src/ass/acm/credential.service.ts`) | Service User | Wrong current passwords count toward the lockout. Other sessions are ended. |
| UC-ASS-02 Recover Account Access | 6 Dec 13:05 | `startAccountRecovery`, `completeAccountRecovery` (`src/ass/acm/recovery.service.ts`) | Service User (signed out) | 6-digit hashed OTP. Email/SMS sending is a stub. Also used to set the first password. |
| UC-ASS-03 Authenticate User | 5 Dec 21:27 | `authenticateUser` + `POST /auth/sessions` (`src/ass/acm/authentication.*`) | Service User | The only HTTP endpoint so far. Lockout: 5 failures → 15 minutes. |
| UC-ASS-04 Terminate Active Session | 6 Dec 13:01 | `terminateActiveSession`, `listActiveSessions` (`src/ass/session-administration.service.ts`) | Central Admin | |
| UC-AGA-01 Configure Roles and Permissions | 6 Dec 13:08 | `configureRolesAndPermissions` (`src/aga/ama/access-model.service.ts`) | Central Admin | Also maintains each facility's grantable allowlist. |
| UC-AGA-02 Assign User Access | 6 Dec 13:09 | `assignUserAccess` (`src/aga/ama/access-assignment.service.ts`) | Central Admin; Facility Admin within the allowlist | All-or-nothing. Fulfils approved requests exactly once. |
| UC-AGA-03 Request Facility User Onboarding | 6 Dec 13:12 | `requestFacilityUserOnboarding` (`src/aga/arg/onboarding-request.service.ts`) | Facility Admin (own facility) | Creates nothing; it is only a request. |
| UC-AGA-04 Review Facility User Onboarding Request | 6 Dec 13:12 | `reviewFacilityUserOnboardingRequest` (`src/aga/arg/onboarding-review.service.ts`) | Central Admin | Never applies changes. The decision is only recorded while the request is still Pending. |
| UC-AGA-05 Request Facility User Access Change | 6 Dec 14:00 | `requestFacilityUserAccessChange` (`src/aga/arg/access-change-request.service.ts`) | Facility Admin (own facility) | Only for users already assigned there; not for themselves or other administrators. One pending request per user. |
| UC-AGA-06 Review Facility User Access Change Request | 6 Dec 14:00 | `reviewFacilityUserAccessChangeRequest` (`src/aga/arg/access-change-review.service.ts`) | Central Admin | Approve, reject, or approve with changes (original items kept). Fulfilled later through UC-AGA-02. |
| UC-AGA-07 Authorize Service Access | 6 Dec 14:06 | `authorizeServiceAccess` (`src/aga/rta/authorization.service.ts`) | WAH4C / WAH4H / WAH4PCE (service credentials) | Fails closed; returns only `Authorized` / `Denied` and a decision id. Read-only; its only write is the audit record. A failed audit write means Denied. No endpoint yet (`POST /authorize` is the API layer's). |
| UC-FMG-01 Onboard Healthcare Facility | 6 Dec 13:52 | `onboardHealthcareFacility` (`src/fmg/fa/facility-onboarding.service.ts`) | Central Admin | Unique code; optional Philippine address (barangay, city, province, region, postal code, coordinates). |
| UC-FMG-02 Update Facility Information | 6 Dec 13:52 | `updateFacilityInformation` (`src/fmg/fa/facility-information.service.ts`) | Central Admin | Name, type, address, Active/Inactive. Never deletes. |
| UC-FMG-03 Configure Facility Module Availability | 6 Dec 13:54 | `configureFacilityModuleAvailability` (`src/fmg/mag/module-availability.service.ts`) | Central Admin | Enabled / Disabled / Removed. Fulfils approved module requests exactly once. |
| UC-FMG-04 Request Facility Module Change | 6 Dec 13:54 | `requestFacilityModuleChange` (`src/fmg/mag/module-change-request.service.ts`) | Facility Admin (own facility) | Changes nothing; it is only a request. One pending request per module. |
| UC-FMG-05 Review Facility Module Change Request | 6 Dec 13:55 | `reviewFacilityModuleChangeRequest` (`src/fmg/mag/module-change-review.service.ts`) | Central Admin | Status only; a modified approval names the approved status. |
| UC-OSO-01 Review Operational & Security Information | 6 Dec 14:09 | `reviewOperationalAndSecurityInformation` (`src/oso/oversight-review.service.ts`) | Central Admin (C8) | Operational snapshot (counts only) plus a paged, filtered audit-trail search. |
| UC-OSO-02 Generate Operational Report | 6 Dec 14:09 | `generateOperationalReport` (`src/oso/operational-report.service.ts`) | Central Admin (C8) | Snapshot plus audited actions by use case and outcome for a period (≤ 366 days), JSON or CSV. Returned, not stored. |

**Also built:**
- A global session check and access guard that denies by default.
- The shared use-case runner, which handles the transaction, audit, Denied/Failure handling and rollback.

**Not built yet:**
- All API endpoints other than sign-in (the API layer is another developer's).
- The MongoDB audit store, and the outbox relay to it.

### How onboarding fits together

1. The Facility Administrator requests onboarding (UC-AGA-03).
2. A Central Administrator approves it (UC-AGA-04).
3. A Central Administrator creates the account with `sourceRequestId` (UC-IAL-01).
4. A Central Administrator assigns the approved access with `sourceRequestId` (UC-AGA-02). The request is marked fulfilled here, exactly once.
5. The new user sets their own password (UC-ASS-02) and signs in (UC-ASS-03).

## 3. Testing (6 December 2026, 14:12 PHT)

| Check | Result |
|---|---|
| Typecheck | clean |
| Lint | clean |
| Unit tests | 46 passed in 8 suites |
| Integration tests (real PostgreSQL 18) | 189 passed in 20 suites |
| Smoke test against Neon `dev` (`scripts/dev/smoke.ts`, run `mxbg1nl0`, 14:11 PHT) | 62 of 62 steps passed (the previous run, `mxbehqv1` at 13:28 PHT, covered the first 12 use cases: 39 of 39) |

**What the integration tests cover for every use case:**
- the main flow
- the wrong actor
- invalid input
- a database failure, which rolls back and is audited as a Failure

**Tests specific to some use cases:**
- every Facility Administrator allowlist rejection, plus cross-facility cases
- reviewer ≠ requester; a review never applies changes; a request that is no longer Pending cannot be decided again
- fulfilment rules (exactly once, matching the approved items)
- UC-AGA-07 fail-closed set: missing field, expired session, Deactivated user, no assignment at the facility, Revoke override, disabled module, database error, audit-write error and timeout all return Denied; access at Facility A gives nothing at Facility B
- no secrets in any audit record

**The smoke test** ran every use case end to end against Neon `dev`:
- onboarding from request to sign-in; sign-in over HTTP against the running app
- facility onboarding and update, access-change request → review → fulfilment, module change request → review → fulfilment
- UC-AGA-07 with a WAH4C credential issued for the run (secret never printed; revoked afterwards): Authorized at the facility, Denied at another facility, Denied once the module was disabled
- UC-OSO-01 and UC-OSO-02 as a Central Administrator, refused for a Facility Administrator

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
- **Audit:** Denied and Failure records, and UC-AGA-07 decisions, are only logged until MongoDB is connected. UC-OSO-01/02 read the outbox meanwhile, so they show successful actions only; every result says so in its `coverage` field.
- **Operational report content** (UC-OSO-02): nothing specifies it yet, so it is a conservative minimum (`TODO(report-content)`).
- **UC-AGA-07:** a 3-second evaluation limit; the session must belong to the calling app; module permissions must belong to the calling app's modules.

## 5. Open questions

See CLAUDE.md section 8. These are the ones that block the next steps:

- **C1:** `Authorized` is used (Phase 0 decision), defined once in `src/common/authorization-decision.ts`. Confirm before the API contract is published.
- **Operational report:** what should UC-OSO-02 contain?
- **C5 / C7:** Which use cases own admin scopes, participating services, modules and service credentials? Today they are managed through ops scripts only.
- **C6:** Where are WAH4C, WAH4H and WAH4PCE app accounts linked? There is no table for this in the ERD.
- **Decision 14 details:**
  - Can Facility Administrators remove access?
  - How do they find people who already have an account without seeing other facilities' data?
- **Inactive accounts:** what should the `Inactive` status actually restrict?
- **Tokens:** how do participating apps receive and validate a session token?

## 6. Timeline

Most recent first. Commit ids are on GitHub (https://github.com/avfama/WAHrden).

### 6 December 2026: remaining use cases (`feat/remaining-use-cases`)

| Time (PHT) | What was done | Commit |
|---|---|---|
| 14:50 | This summary: time labels on every use case and this timeline | `1b2f06e` |
| 14:13 | Diagrams regenerated (schema with migration 9; architecture with all 21 use cases) and this summary updated | `27bafee` |
| 14:12 | Smoke test extended to every use case; run `mxbg1nl0` on Neon `dev`: 62 of 62 steps passed. Its WAH4C service credential was revoked at the end | `b56cdaf` |
| 14:10 | Full test run: typecheck and lint clean, 46 unit tests, 189 integration tests in 20 suites | — |
| 14:09 | UC-OSO-02 Generate Operational Report | `6419f8d` |
| 14:09 | UC-OSO-01 Review Operational & Security Information (with the interim audit reader over the outbox) | `9abf19d` |
| 14:06 | UC-AGA-07 Authorize Service Access (fails closed; 27 tests) | `ce88c25` |
| 14:06 | Service API credentials: issue (ops script, secret shown once) and verify (argon2id) | `ec48e52` |
| 14:00 | UC-AGA-06 Review Facility User Access Change Request | `4349bf9` |
| 14:00 | UC-AGA-05 Request Facility User Access Change | `6dff06a` |
| 14:00 | 10 Metro Manila demo facilities (`DEMO-…`) loaded on Neon `dev` (`pnpm db:seed:dev-facilities`, run by the owner) | — |
| 13:57 | Dev-only demo facilities fixture (Manila, Quezon City, Makati, Pasig, Taguig, Caloocan, Marikina, Parañaque, Las Piñas, Valenzuela) | `a00ba7a` |
| 13:57 | Facility address fields (migration 9); applied to Neon `dev` at 13:55 | `d1e1fb2` |
| 13:55 | UC-FMG-05 Review Facility Module Change Request | `f5a9282` |
| 13:54 | UC-FMG-04 Request Facility Module Change | `71d7ee0` |
| 13:54 | UC-FMG-03 Configure Facility Module Availability | `f0f6283` |
| 13:52 | UC-FMG-02 Update Facility Information | `461959f` |
| 13:52 | UC-FMG-01 Onboard Healthcare Facility | `4955186` |

### 6 December 2026: diagrams and the password decision (`docs/diagrams`, `feat/uc-ial-01`)

| Time (PHT) | What was done | Commit |
|---|---|---|
| 13:45 | Backend architecture and database schema diagrams committed, with their generator scripts | `97e5bba` |
| 13:44 | Owner's decision recorded: new accounts start without a password (interim) | `9d531f5` |

### 6 December 2026: UC-IAL-01, first progress summary and smoke test (`feat/uc-ial-01`)

| Time (PHT) | What was done | Commit |
|---|---|---|
| 13:29 | First progress summary; smoke run `mxbehqv1` on Neon `dev` (13:28): 39 of 39 steps passed | `14c929d` |
| 13:26 | UC-IAL-01 Create User Account | `aa2addd` |

### 6 December 2026: use cases 2–11 (`feat/use-cases-2-11`)

| Time (PHT) | What was done | Commit |
|---|---|---|
| 13:13 | Persistence-failure tests for UC-ASS-01, UC-ASS-04 and UC-IAL-03 | `ef80ea2` |
| 13:12 | UC-AGA-04 Review Facility User Onboarding Request | `4467827` |
| 13:12 | UC-AGA-03 Request Facility User Onboarding | `c9bbe45` |
| 13:09 | UC-AGA-02 Assign User Access (with the decision-14 allowlist checks) | `c82ba13` |
| 13:08 | UC-AGA-01 Configure Roles and Permissions | `da7e461` |
| 13:05 | UC-IAL-03 Update Own Profile | `eb37a22` |
| 13:05 | UC-ASS-02 Recover Account Access | `3b8e0b6` |
| 13:01 | UC-ASS-04 Terminate Active Session | `35d6787` |
| 13:01 | UC-ASS-01 Change Authentication Credential | `5574cbf` |
| 12:59 | UC-IAL-02 Change User Account Status (+ 51-day inactivity job) | `1542576` |
| 12:59 | Service-layer use-case framework and migration 8 (applied to Neon `dev` at 12:56) | `5bd9e1c` |

### 5–6 December 2026: foundations (`feat/postgres-module`, `feat/authenticate-user`, `feat/session-guard`)

| Time (PHT) | What was done | Commit |
|---|---|---|
| 6 Dec 00:44 | Global session check and actor guard (deny by default) | `a8f83fd` |
| 5 Dec 21:27 | UC-ASS-03 Authenticate User: sign-in with lockout and hashed sessions (`POST /auth/sessions`) | `0338a3a` |
| 5 Dec 21:06 | Postgres database layer (Kysely) with generated table types | `f462020` |
| 5 Dec 19:24 | Migrations 1–7 applied to Neon `dev` (24 tables, including the audit outbox) | — |
