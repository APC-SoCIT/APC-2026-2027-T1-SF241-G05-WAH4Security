# WAHrden Backend: Progress Report

**Project:** WAHrden, the Identity, Access and Module Governance platform for the Wireless Access for Health (WAH) ecosystem
**Scope of this report:** the backend database and business logic (service layer)
**Status as of:** 6 December 2026, 14:13 PHT
**Code location:** `APC-SoCIT/APC-2026-2027-T1-SF241-G05-WAH4Security`, branch `feat/remaining-use-cases` (the complete backend)

All times are Philippine time (PHT, UTC+8).

---

## 1. Summary

- **All 21 use cases** in the revised use-case diagrams are built in the backend service layer, across the five WAHrden modules.
- The backend is built with **NestJS** (TypeScript) on **PostgreSQL**, as requested.
- **Every use case is tested.** 46 unit tests and 189 integration tests pass against a real PostgreSQL database. An end-to-end check against the development database passed all 62 steps.
- **Sign-in is available as an API endpoint.** The other use cases are ready as backend services; exposing them as API endpoints is the next phase.
- A few decisions are still needed from the client and the lead developers (section 6).

## 2. Technology

| Layer | Technology |
|---|---|
| Backend framework | NestJS 11 (Node.js, TypeScript) |
| Database | PostgreSQL 18 (hosted development database; the production database has not been touched) |
| Database structure | 24 tables, created through 9 versioned migrations |
| Passwords and secrets | Hashed with argon2id. Session tokens and one-time codes are stored only as hashes and never logged. |
| Audit trail | Every action is recorded. MongoDB, the planned long-term audit store, is not connected yet (section 5). |

## 3. What has been built

### Module 1: Governing User Identity & Accounts

| Use case | Completed (PHT) | What it does |
|---|---|---|
| UC-IAL-01 Create User Account | 6 Dec 13:26 | A WAH Central Administrator, or a Facility Administrator for their own facility, creates an account. No password is set by anyone else; the new user sets their own. Duplicate emails are refused. |
| UC-IAL-02 Change User Account Status | 6 Dec 12:59 | Activates or deactivates an account. Deactivating also ends all of that user's sessions. A daily job marks accounts Inactive after 51 days without a sign-in. |
| UC-IAL-03 Update Own Profile | 6 Dec 13:05 | Users update their own profession, specialty and contact number through WAH4C, WAH4H or WAH4PCE. |

### Module 2: Authenticating Users & Securing Sessions

| Use case | Completed (PHT) | What it does |
|---|---|---|
| UC-ASS-01 Change Authentication Credential | 6 Dec 13:01 | Users change their own password. Their other sessions are ended. |
| UC-ASS-02 Recover Account Access | 6 Dec 13:05 | Account recovery with a 6-digit one-time code sent by email or SMS. New users also set their first password this way. |
| UC-ASS-03 Authenticate User | 5 Dec 21:27 | Sign-in, available as an API endpoint. Five failed attempts lock the account for 15 minutes. |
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

1. The Facility Administrator submits an onboarding request (UC-AGA-03).
2. A WAH Central Administrator reviews and approves it (UC-AGA-04).
3. The Central Administrator creates the account (UC-IAL-01) and assigns the approved access (UC-AGA-02). The request is then marked as fulfilled.
4. The new user sets their own password with a one-time code (UC-ASS-02) and signs in (UC-ASS-03).

Facility Administrators can also add users and grant access directly, but only roles and permissions a Central Administrator has approved for their facility.

### Sample data

For testing, the development database has 10 fictional demo facilities around Metro Manila: Manila, Quezon City, Makati, Pasig, Taguig, Caloocan, Marikina, Parañaque, Las Piñas and Valenzuela. They are placeholders, not real facilities.

## 4. Testing

Last full run: 6 December 2026, 14:10 to 14:12 PHT.

| Check | Result |
|---|---|
| Type checking and code style | Passed, no issues |
| Unit tests | 46 of 46 passed |
| Integration tests (real PostgreSQL database) | 189 of 189 passed |
| End-to-end check against the development database | 62 of 62 steps passed |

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
| API endpoints for the remaining use cases | The backend services are ready. Exposing them as API endpoints (for the portal and for WAH4C, WAH4H and WAH4PCE) is the next phase. Sign-in is already available. |
| MongoDB audit store | Every action is recorded today: successful actions in PostgreSQL, refused or failed attempts in the application log. Once MongoDB is connected, both go there, and the monitoring and reports (UC-OSO-01, UC-OSO-02) will include refused and failed attempts. Until then they show successful actions only, and say so. |
| Email and SMS sending | One-time codes are generated and checked, but no email or SMS provider is connected yet. |

## 6. Decisions needed

**Already applied, awaiting confirmation:**

1. **Name of the permit decision:** `Authorized` (the alternative was `Allowed`). It is defined in one place, so it can still be changed easily.
2. **First password:** new accounts start without a password, and users set their own with a one-time code. Nobody sets or sees another person's password.
3. **Facility Administrators** can add access but not remove it. Removals go through a request to a Central Administrator.

**Still open:**

4. **Operational report (UC-OSO-02):** what should it contain? It currently gives an overview and counts of actions by type and outcome.
5. **Administrator roles, participating apps and their credentials:** no use case covers creating these yet, so for now they are set up by the technical team.
6. **Linking app accounts:** how should a WAHrden user be linked to their WAH4C, WAH4H and WAH4PCE accounts?
7. **Inactive accounts:** what should an Inactive account be prevented from doing? Today it can still sign in.
8. **Sessions in participating apps:** how should WAH4C, WAH4H and WAH4PCE receive and check a user's session after sign-in?
9. **Existing users at a new facility:** how should a Facility Administrator find someone who already has an account, without seeing other facilities' data?

## 7. Timeline

Most recent first.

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
