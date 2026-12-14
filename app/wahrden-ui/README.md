# WAHrden (the WAH4Security system)

Names: WAHrden is the system of the WAH4Security group, WAHgyu is WAH4Clinic's system and WAHter is WAH4Hospital's. There is one client. Super Admins are the client's people who manage access across WAHgyu and WAHter; the clinic and hospital staff are the client's people too.

Centralized identity, single sign-on, role-based access control (RBAC) and module governance for every WAH system (WAHgyu and WAHter):
WAH4Clinic (WAHgyu) and WAH4Hospital (WAHter). WAH4PCE (External Interoperability Service) works through the backend only, so it has no screens or group in this UI.

This repository currently holds the **initial UI/UX foundation**, built from the *WAH Batch 2 UI Guidelines* (Figma).
It is a front-end prototype: all data is demo data in `src/lib/data.ts` and no real authentication happens.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in .next/
npm run start      # serve the production build on http://localhost:5173
npm run typecheck  # next typegen, then tsc --noEmit (strict, no unused code)
```

Stack: **Next.js 16 (App Router), React 19, TypeScript (strict)**, plain CSS driven by design tokens. This is the stack the team agreed
on and the paper states. Each screen is a route under `src/app/`; the screens themselves live in `src/screens/`.

- `src/app/layout.tsx` is the root layout: page title template, icons and the shared providers (`src/components/layout/Providers.tsx`).
- `src/components/layout/Guard.tsx` wraps every page: it keeps a signed-in person signed in across a reload, sends signed-out visitors to `/login`, keeps people without an administrator role out, and draws the navigation around private pages.
- `src/proxy.ts` sets the Content-Security-Policy on every request with a fresh nonce, so only Next.js's own scripts and this site's scripts run. It also allows calls to the WAHrden API on Render only.
- `src/lib/router.tsx` is a thin wrapper over `next/navigation` (`usePath`, `useNavigate`, `useQuery`).
- Pages are rendered per request (needed for the nonce), so the site runs on Vercel or any Node host (`npm run build`, then `npm run start`). It is no longer a static export.

## Connecting to the WAHrden API

The portal runs on built-in prototype data by default. To use the real backend, set `NEXT_PUBLIC_WAHRDEN_API_URL` (or the older name `WAHRDEN_API_URL`, which still works) when building, for example
`https://wahrden-api.onrender.com/api/v1` (on Vercel: Project, Settings, Environment Variables, then redeploy). Nothing else changes.

```bash
NEXT_PUBLIC_WAHRDEN_API_URL=http://localhost:3000/api/v1 npm run dev
```

With the URL set:

- Sign-in goes to `POST /auth/sessions`. The token is kept in `sessionStorage` and sent as `Authorization: Bearer <token>`. A page reload keeps the person signed in while the server still accepts the token. Sign-out calls `DELETE /auth/sessions/current`. A `401` sends the person to the sign-in page.
- The lockout comes from the server (`AccountLocked` with `retryAfterSeconds`), not from the browser.
- **One-time code (OTP) after the password.** If the server answers `POST /auth/sessions` with a challenge instead of a session, the portal shows the code step (6 digits, 5-minute countdown, resend after 30 seconds, "trust this device"). The server side does not exist yet; the endpoints the portal expects are written in [docs/SIGNIN-OTP-API.md](docs/SIGNIN-OTP-API.md). Without a challenge nothing changes.

- `GET /auth/me` decides the role and scope. Administrators then load facilities, roles and people (`/facilities`, `/roles`, `/users`).
- **Sessions** (`GET /sessions`, `POST /sessions/{id}/terminate`) and the **Audit log** (`GET /audit`, last 7 days, up to 600 records) are read from the server when the page opens and on Refresh. A Super Admin can end a session. The server also lists sessions for a Facility Admin, but the portal shows the End button to a Super Admin only.
- Not connected yet, so these screens are empty in API mode: modules, requests (approvals), reports. The create, edit and approve actions still change only the browser's copy. Password reset is off in this mode, and the demo buttons become sample-data buttons.
- The backend must allow this site's address in its `CORS_ORIGINS` (add `http://localhost:5173` for local work).

The client is `src/lib/api.ts`, the shape mapping is in `src/lib/apiMap.ts`, and `src/lib/apiSession.ts` loads everything after sign-in.

In prototype mode (no API address) every sign-in is followed by the code step with the test code `123456`; the two sample-data buttons skip it.

### Sample data accounts

When the site is connected to the API, the sign-in page also shows two **sample data** buttons (Super Admin and Facility Admin). They open the portal on made-up people and facilities. No call is made to the server, nothing is saved, and a yellow "Sample data" banner stays on every page. Signing out returns to the real sign-in. Remove the buttons before handover if the client does not want them.

## Screens

| Route | View |
|---|---|
| `/login` | SSO entry. Email and password only (the client confirmed WAH has no multi-factor authentication). Three wrong passwords in a row pause sign-in for 1 minute, longer after each further failure. After a failed sign-in the page offers "Forgot your password? Reset it now", and a support ticket is available. Scope follows the account role: Super Admin (Supervisory in the client's questionnaire) sees every system, Facility Admins see their own. Healthcare personnel cannot use WAHrden: after a correct password they see "No access to WAHrden" and are signed out again |
| `/` | Command center: stat tiles, needs-attention queue, system health, module use, facility growth, recent events |
| `/modules`, `/modules/assignment` | Module governance (health, version, use, turn off with a reason, ask to turn on) and the facility by module grid |
| `/access/users` | Identity governance: search, filter, change role or facility with a reason, deactivate or reactivate |
| `/access/roles` | Roles and permissions: 6 roles, 8 actions, all-roles grid, inheritance; save with a reason |
| `/access/facilities` | Facility governance: registry with detail tabs (read-only) |
| `/approvals` | Approval queue ("Access review"): approve or reject, reason needed to reject |
| `/sessions`, `/audit` | Session monitoring with risk (end one or all high-risk) and the audit log explorer with severity |
| `/analytics`, `/reports`, `/settings` | Analytics, reports and system settings (sample data; settings are preview only) |
| `/signed-out` | Session timeout pattern |

The group switcher sits at the top of every page and scopes lists, counts and approvals to All groups or one group.
"Display and comfort" (text size, typeface, contrast, spacing, scrollbars) is reachable from every screen.

## Folder map

```
src/styles/      tokens.css (design tokens), base.css, components.css (Core components), kit.css (WAH4Security kit + pages)
src/components/ui/      Core components: Button, Chip, Form, Feedback, Dialog, Menu, Nav, Surface
src/components/layout/  AppShell (sidebar on laptop, top bar + bottom nav on phone), BrandMark, ErrorBoundary
src/components/kit/     WAH4Security kit: ChangeRequestCard, SessionRow, AuditEventRow, ScopeSwitcher, ComfortPanel, dialogs
src/pages/       one file per view
src/lib/         data, store, router, comfort settings, icons, formatting
docs/DESIGN-TOKENS.md   extracted tokens and where each value came from
```

## Design rules this UI follows

Taken from the guidelines page: status is always a word plus an icon (never colour alone); 48px tap targets; every input
keeps a visible label; one Primary button per area; buttons start with a verb; reasons are required before access changes;
phones never scroll sideways. See `docs/DESIGN-TOKENS.md` for the open items that still need confirmation.

## Alignment with WAHrden v10.4

The demo data and behavior follow `database/` and `diagrams/` (schema `database/mysql/WAHrden_Schema_v10.4.sql`):

- Account status is Active, Inactive or Deactivated. Inactive alone does not deny access; Deactivating signs the person out everywhere.
- Requests have three categories (user onboarding, user access change, module change) and the statuses Pending, Approved, Approved with changes and Rejected. Approving with changes or rejecting needs a reason.
- Approval is not execution: an approved request shows "Apply change" as a separate step, and each step is written to the audit log.
- Modules can be On, Not on, Request sent or Setup failed (Config_Failed, with a Retry setup action).
- Sessions carry the WAH app and the statuses Active, Ended, Expired and Signed out by deactivation.
- Audit events show the use case code (for example UC-AGA-06), the actor type (User, WAH service, System) and an outcome of Success, Denied or Failure.
- WAH4PCE has no frontend. It appears only as a backend service in the audit log (for example UC-AGA-07 service requests). WAH4Clinic and WAH4Hospital share almost the same roles. Demo data is invented; the UI does not call a backend yet.


## Content source

Roles, facility types and fields, session fields, the sign-in method and the responsibility list follow the client's answers to the requirements questionnaire. The sample data accounts mirror what the server holds (the backend's demo seeds): the 15 WAH4Clinic modules, the 10 demo facilities, and 22 people (Teresa Magbanua Alcantara as Super Admin, four Facility Admins at @wah.admin.com, 17 employees at @wah.com, nine roles including Medical Health Officer); requests, sessions and audit rows are made up, and analytics, reports and settings are still wireframe placeholders. The client's second round of answers is built in: no MFA, the lockout rule, Super Admin and Facility Admin confirmed, who holds each role, the facility onboarding steps, the user creation form (17 fields), the Animal Bite Treatment Center (ABTC) name, Region, Province and Municipality for facilities, who is notified of access changes, and audit records kept at least 1 year and tamper-evident. WAHrden is the identity provider, and there is no emergency (break-glass) access. Still open: password rules, the reason-for-change rule, the final permission matrix, the exact YAKAP module lists, and what DPS and TAC stand for (shown as Data Privacy Statement and Terms and Conditions). Account statuses and request rules follow WAHrden UCDFD v10.7: Active, Inactive, Deactivated and the new Pending Activation. A new account stays Pending Activation until the person uses a one-time link to set their own password, so no password is entered when onboarding. With the API connected, the Modules registry lists the modules the server holds (WAH4Clinic's 15 so far) and how many facilities have each on; a Super Admin can turn a module on or off at every facility (saved on the server with a reason, and in the audit log); module requests, settings for one facility and the per-facility module grid are not connected yet and say so. A Facility Admin sees their own facility only (its people, sessions and audit events), in server mode and in sample data; this is what the screens show, and the server must enforce it too (`visibleFacilityIds` in the backend currently returns the whole WAH group). With the server connected, onboarding and editing a facility, onboarding one person, changing an account's status (deactivate or reactivate, with a reason) and resending an activation link are saved on the server and appear in the audit log; changing a person's access, batch onboarding, requests and approvals are not connected yet and say so instead of pretending to save. A Super Admin can onboard a facility (UC-FMG-01) and edit its information (UC-FMG-02) from the Facilities page: fill the form, review, confirm. A duplicate DOH code or the same name in the same municipality is refused, and the type and system are fixed once registered. Region, province and municipality are chained dropdowns (province waits for the region, municipality for the province, and changing a higher one clears the lower ones) so places cannot be mistyped; the lists in `src/lib/places.ts` are short dummy data until the official PSGC list is agreed with the backend, and barangay stays typed. People are onboarded one at a time (UC-AGA-09) or in a batch (UC-AGA-08: download the template, upload it, review the checks, confirm once; all or nothing). One account can have access at several facilities: an email that already has an account is reused and given access at the new facility. The batch file is a CSV with a Role column in the prototype; the real one is a workbook with a sheet per role category. The prototype has no mail server: an email ending in `.invalid` or containing `bounce` shows the activation-link delivery failure.

## Who can open what

`src/lib/access.ts` holds the rule. Super Admin (Supervisory in the client's questionnaire) opens everything. Facility Admin (Administrator in the questionnaire) opens the people, facilities, sessions and audit log of their own group, and can change roles and add people inside their own facility only. Moving people to another facility and creating facilities are for a Super Admin. Every other role (healthcare personnel) cannot use WAHrden: the sign-in page refuses them. A person can hold several roles; the rule asks if any of them allows the page. The Administrator limits are an assumption to confirm, and the real check must also run on the server.
