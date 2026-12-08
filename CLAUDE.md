# CLAUDE.md — WAHrden

Project context for Claude Code. Read this before working in this repository.

This file has eight parts: **1. Stack**, **2. Rules that must never be broken**, **3. Facility-scoped access model**, **4. Team decisions so far**, **5. Use-case diagrams (revised UCDs)**, **6. SRS–UCD conflicts**, **7. Backend development constraints**, **8. Open questions**. Supporting details (sign-in, requests, audit, conventions) follow them.

## About WAHrden

WAHrden is the central Identity, Access, and Module Governance platform for the Wireless Access for Health (WAH) ecosystem. It manages, in one place:

- user identities and account lifecycle,
- sign-in and sessions,
- facility-scoped role-based access control (RBAC),
- which service modules are on at each facility,
- an audit trail of every governance and authorization decision.

Participating applications are **WAH4C**, **WAH4H** and **WAH4PCE** (see conflict C3 for their full names). WAHrden does **not** contain their clinical workflows or patient data. It answers "may this user do this, at this facility?" and the participating app enforces the answer.

## Order of authority

When sources disagree, follow them in this order:

1. **The lead developers**, including client decisions they relay (section 4). They have the final say.
2. **The revised use-case diagrams** in `docs/ucd/` (architectural baseline v10.4; section 5).
3. **SRS draft sections 1.1–1.3 and 2.1–2.3 only**, ignoring every MySQL 8.0 mention.

Where a conflict below has an "interim rule", follow it until the lead developers decide otherwise. Never resolve a conflict on your own; ask.

---

## 1. Stack

| Layer | Technology |
|---|---|
| Admin and governance portal | Next.js (TypeScript/React) |
| Backend API | NestJS (Node.js/TypeScript), modular REST/JSON |
| Relational store | PostgreSQL (pending final confirmation; see section 4) |
| Audit store | MongoDB, append-only, JSON-schema validated |
| Edge | Cloudflare (TLS, WAF) and Apache2 reverse proxy |
| Participating apps | WAH4C, WAH4H, WAH4PCE, over HTTPS/JSON |

Design method: COMET, documented with UML 2.5 and the C4 model.

---

## 2. Rules that must never be broken

1. **Fail closed.** `POST /authorize` returns a deny decision on any missing context, invalid session, Deactivated user, missing facility assignment, disabled module, or database/audit failure. It never defaults to a permit decision. (The decision values' names are conflict C1.)
2. **Approving is not applying.** Approving a governance request (`Approved` or `ModifiedApproved`) only updates the request's status. It never creates an account, changes access or toggles a module. The actual change is a separate, audited action by a WAH Central Administrator, linked back with `source_request_id`. (Facility Administrators may also make direct changes within their allowlist, without a request; see decision 14.)
3. **Never store secrets in plain text.** Passwords are hashed with argon2id or bcrypt. Session tokens and OTP codes are stored only as cryptographic hashes (`token_hash`, `code_hash`). Never log a password, token or OTP.
4. **Failed changes roll back but are still audited.** A failed or denied state change rolls back all relational changes and still writes a `Denied` or `Failure` record to the MongoDB audit store.
5. **Audit is append-only.** The MongoDB account the app uses may only insert and read (`insert`, `find`). No updates or deletes of audit records.
6. **No cross-facility leakage.** Effective permissions are computed within one (user, facility) pair only. Access granted at Facility A never applies at Facility B.
7. **Authentication is not authorization.** Signing in (UC-ASS-03) grants no access to any participating-service function. Only UC-AGA-07 (`POST /authorize`) decides that.
8. **Facility Administrators can never exceed their allowlist.** They cannot create or edit roles or permissions (UC-AGA-01 is Central-only), and they can grant only the roles and permissions a WAH Central Administrator has made grantable at their facility (decision 14).

---

## 3. Facility-scoped access model

- **Global catalog:** `roles`, `permissions` (each optionally tied to one module), and `role_permissions` mapping them. Roles are defined once, globally.
- **Facility assignments:** a user is assigned to a facility (`user_facility_assignments`), gets roles at that facility (`assignment_roles`), and may get explicit per-permission overrides (`assignment_permission_overrides`) of type `Grant` or `Revoke`.
- **Effective permissions at a facility** = (permissions from the user's active roles at that facility) + (`Grant` overrides) − (`Revoke` overrides).
- **Admin scopes** (`administrative_assignments`):
  - `Central`: WAH Central Administrators, no facility.
  - `Facility`: Facility Administrators, exactly one facility.
- **Grantable allowlist** (decision 14; working table names `facility_grantable_roles` and `facility_grantable_permissions`): for each facility, the WAH Central Administrator chooses which existing roles and permissions that facility's Facility Administrator may grant. Only roles and permissions on this list can be granted by a Facility Administrator, and only at their own facility.
- **Modules per facility** (`facility_modules`): `Enabled`, `Disabled` or `Removed`, independent of roles. A permission tied to a module is denied at any facility where that module is not `Enabled`.
- **Authorization** (`POST /authorize`, UC-AGA-07): called by WAH4C, WAH4H and WAH4PCE using service credentials (`service_api_credentials`: client id and hashed secret). It checks account status, session validity, facility assignment, effective permissions and module availability, returns a permit or deny decision, and writes every decision to the audit store.

---

## 4. Team decisions so far

| # | Decision | Notes |
|---|---|---|
| 1 | **The lead developers have the final say** on design. | See "Order of authority". |
| 2 | **Only SRS sections 1.1–1.3 and 2.1–2.3 apply.** | Ignore every other SRS section unless told otherwise. |
| 3 | **Ignore every mention of MySQL 8.0** in the SRS. | It is outdated. |
| 4 | **Relational database: PostgreSQL**, per the team's ERD. | Pending final confirmation; ask before writing engine-specific code. |
| 5 | **Break-glass (emergency override) access is out of scope.** | Decided 30 Nov 2026. Do not build it. |
| 6 | **WAHrden is the identity provider.** | It stores credentials and issues sessions itself; no external IdP. |
| 7 | **Admins are split into Central and Facility scopes.** | Central admins have no facility; Facility admins have exactly one. |
| 8 | **Permission exceptions use explicit `Grant` / `Revoke` overrides** per facility assignment. | Revoke removes a permission a role would otherwise give. |
| 9 | **Request reviews end in `Approved`, `ModifiedApproved` or `Rejected`.** | `ModifiedApproved` keeps the original requested items alongside the reviewer's changes. Fulfilment is separate (rule 2). |
| 10 | **Accounts go `Inactive` after 51 consecutive days** without a successful login. | Done by a daily scheduled job. |
| 11 | **Lockout: 3 failed sign-in attempts → 1-minute lockout, doubling for each further lock (capped at 24 hours)**, cleared automatically. | No manual unlock needed. Replaced the SRS's 5 tries / 15 minutes on 8 Dec 2026 (frontend portal rules; interim, pending lead-developer confirmation). |
| 12 | **The ERD in this repository is the schema reference.** | Table names in this file come from the SRS and are working names; follow the ERD where they differ, and ask if unsure. |
| 13 | **The revised UCDs (`Revised_UCDs.zip`) define the modules, actors and use cases.** | They outrank the SRS (see "Order of authority"), but not decision 14. |
| 14 | **Facility Administrators can onboard users and grant access directly, within an allowlist.** Client decision, relayed 3 Dec 2026. | They can add new users to the modules at their own facility and grant roles and permissions, but only those the WAH Central Administrator ("Super Administrator") has allowed. They cannot create or edit roles or permissions. This overrides the UCDs' actor for UC-IAL-01 and UC-AGA-02 (conflict C10). Details still open (section 8). |
| 15 | **The WAHrden portal is for administrators only.** Project owner's decision, 9 Dec 2026 (interim, pending lead-developer confirmation; conflict C11). | Only a WAH Central Administrator or a Facility Administrator (at an active facility) gets a portal session. Other WAH Service Users stay in the database but are refused at portal sign-in (403 `NoPortalAccess`, only after a correct password, not counted toward lockout) and on every portal endpoint; admin status is re-checked on every request. They still sign in through WAH4C / WAH4H / WAH4PCE: the app calls UC-ASS-03 with its own service credentials, so UC-AGA-07 keeps working. Activation and account recovery (UC-ASS-02) stay open to everyone; UC-ASS-01 (change password while signed in) is portal-only, so staff use recovery. |
| 16 | **Frontend portal rules**, adopted 7–8 Dec 2026 (interim, pending lead-developer confirmation; conflict C12). | New accounts start `PendingActivation` and set their first password through a single-use 72-hour activation link. More than one Facility Administrator per facility is allowed. Facility Administrators may also remove roles and add `Revoke` overrides at their facility (at least one role stays), change the account status of people at their facility, see people across their WAH group, see their own facility's audit log, and see and end sessions in their WAH group. Requesters may cancel a `Pending` request. Modules can be switched for all facilities at once. "Super Admin" and "Facility Admin" exist as roles for display, but authority still comes only from `administrative_assignments`. |
| 17 | **Settled 4 Dec 2026 by the project owner** (interim, pending lead-developer confirmation). | The permit decision is **`Authorized`** (C1). "Super Administrator" = WAH Central Administrator. The grantable allowlist is per facility. |

---

## 5. Use-case diagrams (revised UCDs)

The revised use-case diagrams come from `Revised_UCDs.zip`. Extract it into `docs/ucd/` in this repository and open the relevant figure before working on a use case.

| File in `docs/ucd/` | Diagram |
|---|---|
| `Figure_VIIIa_00_High_Level_WAHrden.png` | All five modules and their actors |
| `Figure_VIIIb_01_Governing_User_Identity_Accounts.png` | Module 1 (IAL) |
| `Figure_VIIId_02_Authenticating_Users_Securing_Sessions.png` | Module 2 (ASS) |
| `Figure_VIIIc_02_1_Authenticating_and_Managing_of_Credentials.png` | Submodule 2.1 (ACM) |
| `Figure_VIIIe_03_Governing_User_Access_Authorizing_Services.png` | Module 3 (AGA) |
| `Figure_VIIIf_03_1_Access_Model_Assignment.png` | Submodule 3.1 (AMA) |
| `Figure_VIIIg_03_2_Access_Request_Governance.png` | Submodule 3.2 (ARG) |
| `Figure_VIIIh_03_3_Runtime_Authorization.png` | Submodule 3.3 (RTA) |
| `Figure_VIIIk_04_Facility_Module_Governance.png` | Module 4 (FMG) |
| `Figure_VIIIi_04_1_Facility_Administration.png` | Submodule 4.1 (FA) |
| `Figure_VIIIj_04_2_Module_Availability_Governance.png` | Submodule 4.2 (MAG) |
| `Figure_VIIIl_05_Operational_Security_Oversight.png` | Module 5 (OSO) |

### Modules, submodules and use cases (21 in total)

| Module | Submodule | Use case | Actor allowed to perform it |
|---|---|---|---|
| 1 IAL: Governing User Identity & Accounts | none | UC-IAL-01 Create User Account | WAH Central Administrator; **Facility Administrator** for their own facility (decision 14) |
| | | UC-IAL-02 Change User Account Status | WAH Central Administrator (plus the daily inactivity job; conflict C9) |
| | | UC-IAL-03 Update Own Profile | WAH Service User, through WAH4C / WAH4H / WAH4PCE (supporting actors only) |
| 2 ASS: Authenticating Users & Securing Sessions | 2.1 ACM: Authentication & Credential Management | UC-ASS-01 Change Authentication Credential | WAH Service User |
| | | UC-ASS-02 Recover Account Access | WAH Service User |
| | | UC-ASS-03 Authenticate User | WAH Service User |
| | none (module level) | UC-ASS-04 Terminate Active Session | WAH Central Administrator |
| 3 AGA: Governing User Access & Authorizing Services | 3.1 AMA: Access Model & Assignment | UC-AGA-01 Configure Roles and Permissions | WAH Central Administrator |
| | | UC-AGA-02 Assign User Access | WAH Central Administrator; **Facility Administrator** at their own facility, allowlisted roles and permissions only (decision 14) |
| | 3.2 ARG: Access Request Governance | UC-AGA-03 Request Facility User Onboarding | Facility Administrator |
| | | UC-AGA-04 Review Facility User Onboarding Request | WAH Central Administrator |
| | | UC-AGA-05 Request Facility User Access Change | Facility Administrator |
| | | UC-AGA-06 Review Facility User Access Change Request | WAH Central Administrator |
| | 3.3 RTA: Runtime Authorization | UC-AGA-07 Authorize Service Access | WAH4C, WAH4H, WAH4PCE (external systems) |
| 4 FMG: Governing Facilities & Configuring Modules | 4.1 FA: Facility Administration | UC-FMG-01 Onboard Healthcare Facility | WAH Central Administrator |
| | | UC-FMG-02 Update Facility Information | WAH Central Administrator |
| | 4.2 MAG: Module Availability Governance | UC-FMG-03 Configure Facility Module Availability | WAH Central Administrator |
| | | UC-FMG-04 Request Facility Module Change | Facility Administrator |
| | | UC-FMG-05 Review Facility Module Change Request | WAH Central Administrator |
| 5 OSO: Monitoring Operations & Security | none | UC-OSO-01 Review Operational & Security Information | WAH Central Administrator |
| | | UC-OSO-02 Generate Operational Report | WAH Central Administrator |

What the diagrams state explicitly:

- External WAH services interact with **Modules 1 and 3 only**: UC-IAL-03 (as supporting actors) and UC-AGA-07. Interim exception (decision 15): a WAH app also calls UC-ASS-03 (Module 2) with its own service credentials to sign its user in.
- Role/permission configuration (UC-AGA-01) and user-access assignment (UC-AGA-02) are separate responsibilities.
- Request submission and review are separate actor goals. Approval does not create an account or execute an access assignment.
- Direct module configuration (UC-FMG-03) is separate from the request/review flow. Submitting a request does not change module availability.
- Facility onboarding (UC-FMG-01) and facility-information maintenance (UC-FMG-02) are separate.
- Interactive review (UC-OSO-01) and report generation (UC-OSO-02) are separate goals, with no «include» or «extend» between them.
- Runtime authorization is separate from authentication and from user-access assignment. If the context cannot be established, no permit decision is returned.

---

## 6. SRS–UCD conflicts

Each conflict lists what the SRS (retained sections) says, what the revised UCDs say, and the interim rule to follow until the lead developers decide.

| # | Conflict | SRS says | UCDs say | Interim rule |
|---|---|---|---|---|
| C1 | **Name of the permit decision** | 1.1, 2.2: `POST /authorize` returns **`Allowed`** or `Denied`. | RTA diagram: services enforce the returned **`Authorized`** / `Denied` decision. | Define the decision values once, as a single TypeScript enum used everywhere (API, audit, tests), so it can be renamed in one place. Ask which name to use before the API contract is published. |
| C2 | **Module and submodule codes** | 1.1, 2.2 group functions by submodule codes only (AMA/ARG/RTA, FA/MAG), with no module codes AGA or FMG and no ACM. Section 1.5 (outside the retained sections) also lists UAM, ALM, AUT, SES, AUD, OVD and RPT. | Five modules (IAL, ASS, AGA, FMG, OSO) and seven submodules (ACM, AMA, ARG, RTA, FA, MAG). IAL and OSO have no submodules. UAM, ALM, AUT, SES, AUD, OVD and RPT do not exist. | Follow the UCD hierarchy for code structure and naming (section 7). Do not create UAM, ALM, AUT, SES, AUD, OVD or RPT. |
| C3 | **Actor and system names** | 1.3: user classes include **"End User"**. 2.1: WAH4C = "WAH for Clinics", WAH4PCE = **"WAH for Primary Care Enterprises"**. | **"WAH Service User"**. WAH4C = "WAH4Clinic", WAH4PCE = **"External Interoperability Service"**. | Use "WAH Service User" in code and docs. In code, refer to systems only by their codes (`WAH4C`, `WAH4H`, `WAH4PCE`). Ask what WAH4PCE stands for before writing user-facing text about it. |
| C4 | **Administrators signing in** (see decision 15) | 2.1: Central and Facility Administrators use the portal, which requires sign-in. | Only the **WAH Service User** is linked to ACM (UC-ASS-01 to 03). Neither administrator actor is shown authenticating. | Treat administrators as WAH Service Users who also hold an admin scope: they sign in through UC-ASS-03 like everyone else. Since decision 15, only they get portal sessions; other WAH Service Users sign in through a WAH app only. Confirm with the lead developers. |
| C5 | **Granting admin scopes** | 2.2: Central and Facility administrative scopes (`administrative_assignments`) are managed alongside facility onboarding (UC-FMG-01 to 02). | FA has only UC-FMG-01 Onboard and UC-FMG-02 Update. **No use case creates or removes an admin scope**, though UC-AGA-03, UC-AGA-05 and UC-FMG-04 require the Facility Administrator to hold one. | Build the `administrative_assignments` model and service. Expose no portal endpoint for it until a use case is approved; manage scopes through a seed/ops script only. Ask which use case should own it. |
| C6 | **Editing identities and linking app accounts** | 1.1, 2.2: UC-IAL-01 "provisions **and updates**" identities, professional profiles, recovery channels and **external app account associations** (linking to WAH4C/WAH4H/WAH4PCE accounts). | UC-IAL-01 is **"Create User Account"** only. No use case updates an identity after creation or links/unlinks an app account. | Implement those fields as part of account creation (UC-IAL-01). Do not build later editing or linking/unlinking endpoints until the lead developers assign them to a use case. |
| C7 | **Registering services, modules and service credentials** | 2.1: participating services authenticate with `service_api_credentials`; modules belong to services. | **No use case** registers a participating service, registers a module, or issues/rotates service credentials. | Manage participating services, modules and service credentials through seed data and an ops-only script. Expose no portal endpoint for them. Ask which use case should own them. |
| C8 | **Who can see audit logs and reports** | 2.1: "Administrative Portal Users (WAH Central Administrators and Facility Administrators)" … inspect audit logs and generate reports. | OSO (UC-OSO-01, UC-OSO-02) has **only the WAH Central Administrator**. The Facility Administrator is linked to Modules 3 and 4 only. | Restrict all OSO endpoints to Central Administrators, except that Facility Administrators may read their own facility's audit log (decision 16, interim). They get no monitoring or report endpoints. |
| C9 | **Automatic inactivity actor** | 2.2: a daily System scheduler moves accounts to `Inactive` after 51 days (UC-IAL-02). | UC-IAL-02 shows only the WAH Central Administrator; no system actor. | Implement the daily job as an automated path of UC-IAL-02, audited with actor type `System`. No question needed unless the lead developers object. |
| C10 | **Facility Administrators granting access directly** (client decision 14) | 2.2: Facility Administrators only *submit* onboarding and access-change requests (UC-AGA-03, UC-AGA-05); a WAH Central Administrator fulfils them. | UC-IAL-01 and UC-AGA-02 have **only the WAH Central Administrator**. The Facility Administrator is linked to the request use cases only. | Follow decision 14 (widened by decision 16): Facility Administrators may perform UC-IAL-01 and UC-AGA-02 at their own facility, within the allowlist (section 7). Keep UC-AGA-03 and UC-AGA-05 for anything outside the allowlist. The UCDs and the SRS need updating to match. |
| C11 | **Who may use the portal** (decision 15) | 2.1: Administrative Portal Users are the administrators; it does not say whether other users may sign in to the portal. | UC-ASS-01 to 03 belong to the WAH Service User; external services interact with Modules 1 and 3 only. | Follow decision 15: portal sessions for administrators only; other users sign in only through a WAH app, which presents its service credentials to UC-ASS-03. Ask the lead developers to confirm. |
| C12 | **Facility Administrator powers beyond decision 14** (decision 16) | 2.2: Facility Administrators submit requests; audit and reports are for administrators. | UC-IAL-02, UC-ASS-04 and OSO have only the WAH Central Administrator. | Follow decision 16 (it overrides C8's "no audit for Facility Administrators" and section 7's interim "cannot remove or reduce access"). Ask the lead developers to confirm. |

---

## 7. Backend development constraints

### Code structure

- **One NestJS module per UCD module**, with a nested module per submodule:

```
src/
  ial/                 # Module 1 — no submodules
  ass/                 # Module 2
    acm/               # Submodule 2.1 (UC-ASS-01..03)
                       # UC-ASS-04 lives at ass/ level
  aga/                 # Module 3
    ama/               # Submodule 3.1 (UC-AGA-01, 02)
    arg/               # Submodule 3.2 (UC-AGA-03..06)
    rta/               # Submodule 3.3 (UC-AGA-07)
  fmg/                 # Module 4
    fa/                # Submodule 4.1 (UC-FMG-01, 02)
    mag/               # Submodule 4.2 (UC-FMG-03..05)
  oso/                 # Module 5 — no submodules
  common/              # audit writer, guards, decision enum, errors
```

- **One service method per use case**, named after it, with the use-case code in a doc comment (for example, `createUserAccount()` for `UC-IAL-01`). Do not merge two use cases into one method or endpoint: the diagrams keep them separate on purpose.
- **Do not add use cases** that are not in section 5. If a feature seems to need one (see C5, C6, C7), stop and ask.

### Who can call what

- **Enforce the actor column of section 5 on every endpoint** with a guard. A use case for the WAH Central Administrator must reject a Facility Administrator, and the reverse.
- **Facility Administrators are limited to their own facility.** Every Facility Administrator endpoint (UC-AGA-03, UC-AGA-05, UC-FMG-04) resolves the facility from their `administrative_assignments` row. It never trusts a facility id from the request body. UC-AGA-05 may only target users already assigned to that facility.
- **Facility Administrator direct access (decision 14)** goes through the same `createUserAccount()` (UC-IAL-01) and `assignUserAccess()` (UC-AGA-02) methods as Central Administrators, with these extra checks for a Facility Administrator caller, all inside the transaction:
    - the target facility is the one in their `administrative_assignments` row, never one from the request body;
    - every role granted is on that facility's `facility_grantable_roles` list;
    - every `Grant` override is on that facility's `facility_grantable_permissions` list;
    - the module of every permission involved is `Enabled` at that facility;
    - they cannot grant or remove admin scopes, and cannot create or edit roles or permissions (UC-AGA-01);
    - they cannot change their own access. Since decision 16 (interim) they may remove roles and add `Revoke` overrides at their facility, as long as the person keeps at least one role.
  Any failed check rejects the whole change, and the rejection is audited.
- **The allowlist is managed by WAH Central Administrators only.** Treat its maintenance as part of UC-AGA-01 (Configure Roles and Permissions) until the lead developers assign it elsewhere.
- **Keep service-to-service endpoints apart from portal endpoints.** Only UC-AGA-07 (`POST /authorize`) and the UC-IAL-03 profile endpoints accept service credentials, plus one exception (decision 15): app sign-in (UC-ASS-03, `POST /auth/sessions`), where the app's credentials only decide which app the session is for. Naming an app without its credentials is refused. Service credentials must be rejected on every other endpoint, and user sessions rejected on `/authorize` and the profile endpoints. App sessions are refused on every portal endpoint (they serve UC-AGA-07, UC-IAL-03 and sign-out only). Reject calls without valid service credentials with HTTP 401 and audit them.
- **Portal endpoints are for administrators only** (decision 15). Use the admin actors, or `PortalUser` (any administrator with a portal session) for functions every administrator has (who-am-I, change password). `ServiceUser` now means any live session and is used only for sign-out.
- **UC-IAL-03** may change only the permitted self-service profile fields. Requests that try to change credentials, account status, roles, permissions, facility access or modules are rejected.

### Requests and fulfilment

- **Review endpoints (UC-AGA-04, UC-AGA-06, UC-FMG-05) only change the request's status.** They must not call any code that creates users, changes assignments or toggles modules.
- **Fulfilment happens through the existing use cases**: UC-IAL-01 and UC-AGA-02 for user requests, UC-FMG-03 for module requests. Those methods accept an optional `source_request_id`. When it is given, check the request is `Approved` or `ModifiedApproved` and not yet fulfilled, then record `fulfilled_at` and `fulfilled_by` in the same transaction.
- **Reviews must check the request is still `Pending` at commit time** (optimistic locking or a conditional update). If it changed, abort the decision instead of overwriting it.

### Authorization endpoint (UC-AGA-07)

- **Evaluate every check and default to deny.** Wrap the whole evaluation so any exception, timeout or audit-write failure returns the deny decision.
- **Return only the decision value** (C1 enum) and a decision id. Never return the user's permission list or any explanation that reveals access details.
- **Keep it fast and read-only.** It performs no writes to the relational database; its only write is the audit record.

### Audit

- **Every use case writes an audit record** to MongoDB with its use-case code (for example `"UC-AGA-04"`), action, outcome (`Success`, `Denied`, `Failure`), actor (user, service or `System`), target, facility id, and before/after snapshots where state changed.
- **Denied and failed attempts are audited too**, including permission-guard rejections and validation failures.
- **One shared audit writer** in `common/` is used by all modules; no module writes to MongoDB directly.

### Data and lifecycle

- Never hard-delete users, facilities or governance requests; use their lifecycle states.
- Deactivating an account and ending its sessions happen in one transaction.
- Store all timestamps in UTC; convert to Asia/Manila (UTC+8) only for display.
- WAHrden stores staff identity and access metadata only, never patient clinical data.

### Testing

- **Every use case gets tests for its main flow and for each rejection path**: wrong actor, wrong facility scope, invalid input, request no longer `Pending`, and persistence failure.
- **UC-AGA-07 tests must prove fail-closed behaviour.** At minimum, test a missing field, an expired session, a Deactivated user, no assignment at the facility, a `Revoke` override, a disabled module, a database error and an audit-write error. Each must return the deny decision.
- **Cross-facility tests:** a user with access at Facility A must be denied the same permission at Facility B.
- **Allowlist tests (decision 14):** a Facility Administrator must be rejected when granting a role or permission that is not on their facility's allowlist, granting at another facility, granting a permission whose module is not `Enabled`, changing their own access, or calling UC-AGA-01.

---

## 8. Open questions — ask before deciding these

From the SRS–UCD comparison:

- **C1:** Should the permit decision be called `Allowed` or `Authorized`? Interim answer: `Authorized` (decision 17).
- **C3:** What does WAH4PCE stand for: "Primary Care Enterprises" or "External Interoperability Service"?
- **C4:** Confirm that administrators sign in through UC-ASS-03 as WAH Service Users with an admin scope.
- **Decision 15:** Confirm the portal is for administrators only, and that WAH apps sign their users in through UC-ASS-03 with their own service credentials (an exception to the service-credential rule in section 7).
- **C5:** Which use case creates and removes admin scopes (Central and Facility Administrators)?
- **C6:** Which use case edits a user's identity after creation, and links or unlinks their WAH4C/WAH4H/WAH4PCE accounts?
- **C7:** Which use case registers participating services and modules, and issues or rotates service credentials?

From the client's Facility Administrator decision (decision 14):

- Is the "Super Administrator" the same as the WAH Central Administrator, or a separate, higher role? Interim answer: the same (decision 17).
- Is the allowlist set per facility, or once for all facilities? Interim answer: per facility (decision 17).
- Can Facility Administrators create brand-new accounts, or only add people who already have a WAHrden account? If the person already exists (for example, works at another facility), how is that found without showing other facilities' data?
- Do the request use cases (UC-AGA-03, UC-AGA-05) stay, for anything outside the allowlist?
- Can Facility Administrators also remove or reduce access at their facility, or only add it? Interim answer: they may remove roles and add `Revoke` overrides (decision 16).
- Can a Facility Administrator change their own access?

Carried over:

- Final confirmation of PostgreSQL as the relational database.
- How many sessions a user may have open at once: one overall, or one per participating app (one overall would break SSO across apps). Interim answer: one per user per app, with the portal counted as one (4 Dec 2026).
- How to keep the relational database and MongoDB consistent when one write succeeds and the other fails (for example, a transactional outbox table).
- What `Inactive` actually restricts (for example: extra verification at next login, or nothing beyond reporting).
- How a participating app receives and validates the signed-in user's session or token after central login.
- Whether the Central Administrator who approves a request may also be the one who fulfils it.
- How long audit records must be kept.

When the lead developers settle a question, move it into the table in section 4 and update the matching interim rule in section 6.

---

## Accounts and sign-in (details)

- Account states: `Active`, `Inactive`, `Deactivated`.
- Deactivating an account ends all of the user's active sessions in the same transaction.
- Self-service password change (UC-ASS-01); OTP-verified account recovery (UC-ASS-02) and extra verification at sign-in (UC-ASS-03) by email or mobile (`verification_challenges`).
- Session tokens are stored hashed (`sessions`). WAH Central Administrators can view and end sessions (UC-ASS-04).
- Users can update permitted professional profile fields (`user_professional_profiles`) through a participating app (UC-IAL-03).

## Governance requests (details)

- Facility Administrators submit **onboarding** (UC-AGA-03), **access-change** (UC-AGA-05) and **module-change** (UC-FMG-04) requests, for their own facility only.
- WAH Central Administrators review them (UC-AGA-04, UC-AGA-06, UC-FMG-05; decision 9) and fulfil them in a separate step (rule 2, section 7).

## Audit records (details)

Every state-changing action, sign-in attempt, governance review, automated job and authorization decision writes a MongoDB document with an outcome of `Success`, `Denied` or `Failure`, plus before/after snapshots where relevant. Central Administrators can search the audit trail, view monitoring dashboards (UC-OSO-01) and generate reports (UC-OSO-02; export is lower priority).
