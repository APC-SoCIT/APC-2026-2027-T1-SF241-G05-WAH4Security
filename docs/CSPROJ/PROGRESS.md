# WAHrden Backend: Progress Report

**Project:** WAHrden, the Identity, Access and Module Governance platform for the Wireless Access for Health (WAH) ecosystem
**Scope of this report:** the backend database and business logic (service layer)
**Status as of:** 8 December 2026, 20:49 PHT
**Code location:** `APC-SoCIT/APC-2026-2027-T1-SF241-G05-WAH4Security`, branch `feat/api-v1` (the backend with its HTTP API, built on `feat/frontend-rules`)

All times are Philippine time (PHT, UTC+8).

---

## 1. Summary

- **All 21 use cases** in the revised use-case diagrams are built in the backend service layer, across the five WAHrden modules.
- The backend is built with **NestJS** (TypeScript) on **PostgreSQL**, as requested.
- **The backend now follows the portal's rules** (8 December): account activation links, the portal's sign-in lockout, Facility Administrator onboarding (one person or a batch file), removals, request reasons and cancelling, and modules for all facilities (section 3, "Portal rules").
- **Every use case is tested.** 55 unit tests and 256 integration tests pass against a real PostgreSQL database.
- **The HTTP API is built** (8 December): 41 routes under `/api/v1` for every portal page and for WAH4C, WAH4H and WAH4PCE, with sign-in, sign-out, "who am I", CORS for the Vercel frontend, rate limits, one error format and an OpenAPI description (`docs/api/openapi.json`). It is not hosted yet (`docs/api/DEPLOYMENT.md`).
- **MongoDB audit store is connected** (8 December): the backend writes every audit record to MongoDB Atlas through an app user that can only add and read records (checked: changes and deletions are refused).
- A few decisions are still needed from the client and the lead developers (section 6).

## 2. Technology

| Layer | Technology |
|---|---|
| Backend framework | NestJS 11 (Node.js, TypeScript) |
| Database | PostgreSQL 18 on Neon: a development database (with demo data) and the production database (all 12 migrations since 8 Dec 19:20 PHT, no demo data) |
| Database structure | 27 tables, created through 12 versioned migrations |
| Passwords and secrets | Hashed with argon2id. Session tokens and one-time codes are stored only as hashes and never logged. |
| Audit trail | Every action is recorded in MongoDB Atlas (append-only app user). Successful changes pass through a PostgreSQL outbox first, so none are lost while MongoDB is unreachable. |

## 3. What has been built

### Module 1: Governing User Identity & Accounts

| Use case | Completed (PHT) | What it does |
|---|---|---|
| UC-IAL-01 Create User Account | 6 Dec 13:26, updated 8 Dec | A WAH Central Administrator, or a Facility Administrator for their own facility, creates an account with the portal's fields (last, first and middle name, sex, birthday, designation, employer, phone). The account is Pending Activation until the person opens the single-use link sent to their email and sets their own password. Links can be resent. Duplicate emails are refused. |
| UC-IAL-02 Change User Account Status | 6 Dec 12:59, updated 8 Dec | Activates or deactivates an account, with a reason. Facility Administrators can do this for people at their facility. Deactivating also ends all of that user's sessions. A daily job marks accounts Inactive after 51 days without a sign-in. |
| UC-IAL-03 Update Own Profile | 6 Dec 13:05 | Users update their own profession, specialty and contact number through WAH4C, WAH4H or WAH4PCE. |

### Module 2: Authenticating Users & Securing Sessions

| Use case | Completed (PHT) | What it does |
|---|---|---|
| UC-ASS-01 Change Authentication Credential | 6 Dec 13:01 | Users change their own password. Their other sessions are ended. |
| UC-ASS-02 Recover Account Access | 6 Dec 13:05 | Account recovery with a 6-digit one-time code sent by email or SMS. (New users now use their activation link instead.) |
| UC-ASS-03 Authenticate User | 5 Dec 21:27, updated 8 Dec | Sign-in, available as an API endpoint. Three failed attempts lock the account for 1 minute, doubling with each further lock. Also: "who am I" and sign-out for the portal. |
| UC-ASS-04 Terminate Active Session | 6 Dec 13:01 | Central Administrators view and end active sessions. |

### Module 3: Governing User Access & Authorizing Services

| Use case | Completed (PHT) | What it does |
|---|---|---|
| UC-AGA-01 Configure Roles and Permissions | 6 Dec 13:08 | Central Administrators manage roles, permissions, and the list of roles and permissions each facility's administrator may grant. |
| UC-AGA-02 Assign User Access | 6 Dec 13:09 | Assigns users to facilities with roles and permission exceptions. Facility Administrators may grant only what is on their facility's approved list. |
| UC-AGA-03 Request Facility User Onboarding | 6 Dec 13:12 | A Facility Administrator requests a new user for their facility. |
| UC-AGA-04 Review Facility User Onboarding Request | 6 Dec 13:12 | A Central Administrator approves, approves with changes, or rejects. Approval does not itself create the account. |
| UC-AGA-05 Request Facility User Access Change | 6 Dec 14:00 | A Facility Administrator requests an access change for a user at their facility. |
| UC-AGA-06 Review Facility User Access Change Request | 6 Dec 14:00 | A Central Administrator approves, approves with changes, or rejects. |
| UC-AGA-07 Authorize Service Access | 6 Dec 14:06 | WAH4C, WAH4H and WAH4PCE ask whether a user may perform an action at a facility, and get `Authorized` or `Denied`. Anything missing or failing gives `Denied`. Access at one facility never applies at another. |

### Module 4: Governing Facilities & Configuring Modules

| Use case | Completed (PHT) | What it does |
|---|---|---|
| UC-FMG-01 Onboard Healthcare Facility | 6 Dec 13:52 | Registers a facility, with an optional Philippine address (barangay, city or municipality, province, region, postal code, map coordinates). |
| UC-FMG-02 Update Facility Information | 6 Dec 13:52 | Updates a facility's name, type, address, or Active/Inactive status. |
| UC-FMG-03 Configure Facility Module Availability | 6 Dec 13:54 | Turns a service module on (Enabled), off (Disabled) or Removed at a facility. |
| UC-FMG-04 Request Facility Module Change | 6 Dec 13:54 | A Facility Administrator requests a module change for their facility. |
| UC-FMG-05 Review Facility Module Change Request | 6 Dec 13:55 | A Central Administrator approves, approves with changes, or rejects. |

### Module 5: Monitoring Operations & Security

| Use case | Completed (PHT) | What it does |
|---|---|---|
| UC-OSO-01 Review Operational & Security Information | 6 Dec 14:09 | Central Administrators see a current overview (accounts, locked accounts, active sessions, facilities, modules, open requests) and search the audit trail. |
| UC-OSO-02 Generate Operational Report | 6 Dec 14:09 | Central Administrators generate a report for a chosen period (up to one year), as JSON or CSV. |

### How a new user is onboarded

1. A Facility Administrator (or Super Admin) onboards the person with a role their facility may grant, one at a time (UC-AGA-09) or from a batch file that is checked first (UC-AGA-08). Someone who already has an account is given access instead of a second account.
2. The new account is Pending Activation, and an activation link is emailed to the person.
3. The person opens the link, sets their own password, and signs in (UC-ASS-03).

Anything outside the facility's approved list still goes through a request (UC-AGA-03) that a WAH Central Administrator reviews (UC-AGA-04) and then carries out (UC-IAL-01, UC-AGA-02).

### Portal rules (8 December 2026)

The frontend team asked the backend to follow the portal's rules where the two differed. What changed:

| Topic | Now |
|---|---|
| Sign-in lockout | 3 failed tries, then a 1-minute lock that doubles each time (up to 24 hours) |
| New accounts | Pending Activation with a single-use, 72-hour activation link; resend; send failures recorded |
| People's details | Split names, sex, birthday, designation, employer; acceptance of the Data Privacy Statement and Terms and Conditions |
| Facilities | DOH code (unique), WAH group (WAH4Clinic / WAH4Hospital), PhilHealth accreditation for YAKAP facilities, contact details, documents checklist (Cipherkey, MOA, MOA annexes, NDA), fixed list of facility types |
| Facility Administrators | Onboard people (single or batch), remove roles and add Revoke exceptions (at least one role stays), change account status for people at their facility, see people across their WAH group, see their own facility's audit log and the sessions of their group |
| Administrators per facility | More than one Facility Administrator per facility is allowed |
| Requests | Reasons required; reviewers give a reason to reject or modify; the requester can cancel while Pending; one queue for all request types |
| Modules | On or off for all facilities at once; a module whose setup failed can be retried |
| Sessions | Device and IP address recorded; Facility Administrators can end sessions in their WAH group |
| New facilities | Start with their type's modules (for example, a Rural Health Unit gets all of them) |
| Audit log | Each record has a severity and the facility's WAH group, so the portal can filter by them (in MongoDB too) |
| Admin roles | "Super Admin" and "Facility Admin" exist as roles, but authority still comes from the administrator assignment, and they cannot be granted through access assignment |

### Sample data

For testing, the development database has 10 fictional demo facilities around Metro Manila: Manila, Quezon City, Makati, Pasig, Taguig, Caloocan, Marikina, Parañaque, Las Piñas and Valenzuela. They are placeholders, not real facilities. Since 8 December it also has demo modules, roles, module states (Enabled, Disabled, setup failed) and demo people in every account status. Demo requests are added once a Facility Administrator account exists (the team creates administrator accounts itself).

## 4. Testing

Last full run: 8 December 2026, 11:45 PHT.

| Check | Result |
|---|---|
| Type checking and code style | Passed, no issues |
| Unit tests | 55 of 55 passed |
| Integration tests (real PostgreSQL database), including 17 HTTP API tests | 256 of 256 passed |
| API smoke test against the development database (8 Dec) | Health, docs, sign-in refusal, expired-session and missing-credential answers, and CORS all as expected |
| End-to-end check against the development database | 62 of 62 steps passed (6 December; not re-run for the portal rules) |

**For every use case, the tests check that:**
- the normal flow works;
- the wrong kind of user is refused;
- invalid input is refused;
- a database failure undoes the whole change and is recorded.

**Additional checks:**
- Facility Administrators cannot grant anything outside their facility's approved list, or act at another facility.
- A request can only be reviewed once, the reviewer cannot be the person who made the request, and approval alone never changes access.
- **UC-AGA-07** returns `Denied` in every one of these cases:
  - a missing detail
  - an expired session
  - a deactivated user
  - no assignment at the facility
  - a revoked permission
  - a disabled module
  - a database error
  - an audit failure
  - a time-out
- No password, token or one-time code ever appears in the audit trail.

**The end-to-end check** ran the full flows on the development database:
- onboarding from request to first sign-in;
- facility setup and updates;
- access-change and module-change requests from submission to completion;
- service authorization for an app: allowed at the right facility, denied at another facility, and denied after the module was turned off;
- monitoring and report generation.

## 5. Not yet done

| Item | Notes |
|---|---|
| Hosting the API | Render (free plan, Singapore) is chosen and its settings file (`render.yaml`) is ready. The account still has to be created by the project owner; the steps are in `docs/api/DEPLOYMENT.md`. It will use the development database. |
| Email and SMS sending | One-time codes are generated and checked, but no email or SMS provider is connected yet. |

## 6. Decisions needed

**Already applied, awaiting confirmation:**

1. **Name of the permit decision:** `Authorized` (the alternative was `Allowed`). It is defined in one place, so it can still be changed easily.
2. **First password:** new accounts start Pending Activation, and users set their own password with an activation link valid for 72 hours (the portal does not say how long). Nobody sets or sees another person's password.
3. **Facility Administrators** can now remove roles and add Revoke exceptions at their facility, but cannot end a person's access there or lift a Revoke.
3a. **Lockout cap:** the doubling lock stops at 24 hours; the portal does not give a limit.

**Still open:**

4. **Operational report (UC-OSO-02):** what should it contain? It currently gives an overview and counts of actions by type and outcome.
5. **Administrator roles, participating apps and their credentials:** no use case covers creating these yet, so for now they are set up by the technical team.
6. **Linking app accounts:** how should a WAHrden user be linked to their WAH4C, WAH4H and WAH4PCE accounts?
7. **Inactive accounts:** the portal lets them sign in, so the backend does too.
8. **Sessions in participating apps:** how should WAH4C, WAH4H and WAH4PCE receive and check a user's session after sign-in?
9. **Existing users at a new facility:** onboarding by email now reuses an existing account, which tells a Facility Administrator that the email already exists. Is that acceptable?
10. **Use-case codes for onboarding:** UC-AGA-08 (batch) and UC-AGA-09 (single) come from the portal; the diagrams that define them are not in the backend repository yet.
11. **Module requests for all facilities:** the portal shows a Super Admin raising these, but only Facility Administrators submit requests. Not built until this is settled.
12. **Who marks a module's setup as failed:** no screen or use case sets it; for now only the technical team can.
13. **Deactivation by a Facility Administrator** applies to the whole account, so it also ends the person's access at other facilities.

## 7. Timeline

Most recent first.

### 9 December 2026: presentation data

| Time (PHT) | Completed |
|---|---|
| 00:55 | Owner's decision: the WAHrden portal is for administrators only. Regular staff are refused at portal sign-in (403 NoPortalAccess, only after a correct password, audited, not counted toward lockout), and any portal session of someone who is not, or is no longer, an administrator stops working at once. Staff still sign in through their WAH app, which must present its own service credentials, so `POST /authorize` keeps working for them. Activation and account recovery stay open to everyone. Tests: 262 integration and 58 unit tests pass |
| 00:47 | Owner's correction: the 17 sample employees now use `@wah.com` (same accounts, passwords and access); only the Super Admin and Facility Admins keep `@wah.admin.com`. Re-running the seed keeps it that way |
| 00:36 | Sample data for the client presentation, development database only (`pnpm db:seed:presentation`): roles from the client's list (Super Admin, Facility Admin, Physician, Nurse, Dentist, Medical Technologist, Pharmacy, Encoder, Medical Health Officer), 23 permissions over the 15 WAH4C modules, module states and grantable lists at 4 sample facilities, and 17 sample employees (`@wah.admin.com`, fictional) in every account status. The Super Admin, the Facility Admins, the shared demo password and the sample requests come from a separate command the owner runs (`pnpm db:seed:presentation-admins`, password from `PRESENTATION_PASSWORD`). Both steps tested, including an employee signing in and seeing their role and permissions |

### 8 December 2026: HTTP API

| Time (PHT) | Completed |
|---|---|
| 20:49 | The 15 WAH4C modules from the other groups' list (Appointments, Dental Consultation, Facility Settings, General Consultation, Laboratory, Patient, Pharmacy, PhilHealth, Portal, Prescriptions, Profile, Record Access, Reference, Referrals, AI) added to `seeds/catalog.json` and loaded into the production and development databases. Only WAH modules are governed for now. Roles, permissions and each facility type's starting modules wait for the other groups' list |
| 19:18 | Production database brought up to date (owner's go-ahead): backup branch `backup-pre-m8-2026-12-08` made first, then migrations 8 to 12 applied. Existing rows unchanged (1 administrator, 3 participating services, no facilities). No demo data loaded |
| 16:16 | Hosting prepared for Render (free plan, Singapore, development database): `render.yaml` and step-by-step instructions; production build checked locally. Confirmed choices: role changes are sent as add/remove changes, the proposed rate limits stay (sign-in 20 per minute, recovery 5 per 5 minutes, activation 10 to 20 per 5 minutes) |
| 15:41 | MongoDB connected and checked on the development setup: the app user is append-only; a refused sign-in was recorded in MongoDB; 135 waiting records were copied from PostgreSQL |
| 11:52 | README, deployment note and this report updated; pushed |
| 11:51 | API smoke test against the development database |
| 11:45 | Full test run: 55 unit and 256 integration tests passed |
| 11:40 | HTTP API tests: sign-in and sign-out, errors, CORS, rate limits, one allowed and one refused call per area, app credentials |
| 11:30 | 41 API routes for every portal area, UC-AGA-07 and UC-IAL-03; OpenAPI file |
| 11:41 | MongoDB Atlas: audit collection, validator and indexes created |
| 11:20 | API groundwork: `/api/v1`, CORS for the Vercel frontend, rate limits, one error format |

### 8 December 2026: portal rules

| Time (PHT) | Completed |
|---|---|
| 01:30 | README and this report updated; pushed |
| 01:25 | Full test run: 53 unit and 239 integration tests passed |
| 01:20 | New facilities start with their type's modules; database change applied to the development database |
| 01:05 | Facility Administrators can end sessions in their WAH group |
| 00:55 | Audit records carry a severity and WAH group for the portal's audit log (MongoDB fields, indexes and filters) |
| 00:45 | README and this report updated |
| 00:30 | Database changes applied to the development database; demo data loaded |
| 00:30 | Full test run: 50 unit and 236 integration tests passed |
| 00:09 | Tests for activation, onboarding, removals, request cancelling and the queue, all-facility modules, "who am I", and the people list |
| 00:04 | Portal rules in the backend: activation links, lockout, people and facility details, Facility Administrator onboarding and removals, request reasons and cancelling, modules for all facilities |

### 6 December 2026: remaining use cases

| Time (PHT) | Completed |
|---|---|
| 14:13 | Architecture and database diagrams updated to show all 21 use cases |
| 14:12 | End-to-end check extended to every use case: 62 of 62 steps passed |
| 14:10 | Full test run: 46 unit and 189 integration tests passed |
| 14:09 | UC-OSO-02 Generate Operational Report |
| 14:09 | UC-OSO-01 Review Operational & Security Information |
| 14:06 | UC-AGA-07 Authorize Service Access |
| 14:06 | Secure credentials for participating apps (WAH4C, WAH4H, WAH4PCE) |
| 14:00 | UC-AGA-06 Review Facility User Access Change Request |
| 14:00 | UC-AGA-05 Request Facility User Access Change |
| 14:00 | 10 Metro Manila demo facilities loaded into the development database |
| 13:57 | Facility address fields (Philippine address format) added to the database |
| 13:55 | UC-FMG-05 Review Facility Module Change Request |
| 13:54 | UC-FMG-04 Request Facility Module Change |
| 13:54 | UC-FMG-03 Configure Facility Module Availability |
| 13:52 | UC-FMG-02 Update Facility Information |
| 13:52 | UC-FMG-01 Onboard Healthcare Facility |

### 6 December 2026: diagrams, account creation and first checks

| Time (PHT) | Completed |
|---|---|
| 13:45 | Backend architecture and database schema diagrams |
| 13:44 | First-password approach recorded (users set their own) |
| 13:29 | First end-to-end check against the development database: 39 of 39 steps passed |
| 13:26 | UC-IAL-01 Create User Account |

### 6 December 2026: core use cases

| Time (PHT) | Completed |
|---|---|
| 13:13 | Additional failure tests |
| 13:12 | UC-AGA-04 Review Facility User Onboarding Request |
| 13:12 | UC-AGA-03 Request Facility User Onboarding |
| 13:09 | UC-AGA-02 Assign User Access |
| 13:08 | UC-AGA-01 Configure Roles and Permissions |
| 13:05 | UC-IAL-03 Update Own Profile |
| 13:05 | UC-ASS-02 Recover Account Access |
| 13:01 | UC-ASS-04 Terminate Active Session |
| 13:01 | UC-ASS-01 Change Authentication Credential |
| 12:59 | UC-IAL-02 Change User Account Status, with the daily 51-day inactivity job |
| 12:59 | Shared framework for use cases (transactions, audit, error handling) |

### 5 to 6 December 2026: foundations

| Time (PHT) | Completed |
|---|---|
| 6 Dec 00:44 | Access control for every request (denied unless allowed) |
| 5 Dec 21:27 | UC-ASS-03 Authenticate User: sign-in endpoint with lockout and secure sessions |
| 5 Dec 21:06 | Database access layer |
| 5 Dec 19:24 | Database structure created on the development database (24 tables) |
