# WAHrden backend

The backend of WAHrden, the Identity, Access and Module Governance platform for the WAH ecosystem: NestJS 11 (TypeScript) on PostgreSQL 18. It works on **Windows, macOS and Linux**.

- **Progress report:** [docs/CSPROJ/PROGRESS.md](docs/CSPROJ/PROGRESS.md)
- **Diagrams:** [docs/diagrams/](docs/diagrams/)
- **Project rules and decisions:** [CLAUDE.md](CLAUDE.md)

## 1. Prerequisites

| Tool | Version | Check with |
|---|---|---|
| Node.js | **22.9 or newer** (22 LTS recommended; `.nvmrc` says 22) | `node -v` |
| pnpm | **10.30.1** (pinned in `package.json`) | `pnpm -v` |
| Git | any recent | `git --version` |

Install pnpm through Corepack, which ships with Node. Corepack picks the exact pnpm version this project pins:

```bash
corepack enable
```

On Windows, run `corepack enable` once in a terminal opened **as Administrator**. Then close it and use a normal terminal for everything else (see section 6).

You do **not** need PostgreSQL, MongoDB or Docker installed:
- the app uses the team's hosted development database;
- the integration tests start their own PostgreSQL automatically.

## 2. Install

From the repository folder:

```bash
pnpm install --frozen-lockfile
```

`--frozen-lockfile` installs exactly the versions in `pnpm-lock.yaml`, the same as everyone else on the team.

## 3. Configure `.env`

Copy the example file:

```bash
# macOS / Linux
cp .env.example .env
```

```powershell
# Windows (PowerShell)
Copy-Item .env.example .env
```

```bat
:: Windows (Command Prompt)
copy .env.example .env
```

Then fill in `.env`:

| Variable | Value |
|---|---|
| `DATABASE_URL` | The **dev** database connection string (pooled). Ask the backend owner for it privately. Never paste it in chat, issues or commits. |
| `DATABASE_URL_UNPOOLED` | The **dev** database direct connection string (used only by migrations and code generation). From the backend owner as well. |
| `NODE_ENV` | `development` |
| `PORT` | `3000`, or any free port |
| `MONGO_URL` | Optional. The MongoDB audit store (section 10). Leave it empty to run without MongoDB: audit records for denied/failed actions then go to the console only. |
| `CORS_ORIGINS` | Optional. Browser origins allowed to call the API, comma separated (section 11). Default: the deployed Vercel frontend. Add `http://localhost:5173` (or your dev port) to run the frontend locally. |
| `API_DOCS` | Optional. `/api/docs` is on outside production; set `1` to force it on, `0` to turn it off. |
| `TRUST_PROXY_HOPS` | Optional, default `1`. How many proxies sit in front of the API (0 locally, 3 on Render, 2 behind Cloudflare + Apache2), so audit records and rate limits see the real client address. |

`.env` is git-ignored. Never commit it. Use only the **dev** database, never production.

The production database (Neon branch `production`) has all 12 migrations since 8 Dec 2026, and no demo data. Only the database owner migrates it, after making a Neon backup branch first; never run the dev seeds (`db:seed:dev-*`) there.

## 4. Run

The dev database already has its tables and seed data, so you can start right away:

```bash
pnpm start:dev      # development, restarts on code changes
```

or build and run:

```bash
pnpm build
pnpm start
```

The app reads `.env` itself when it starts. It listens on `http://localhost:3000` (or your `PORT`). Every route is under `/api/v1` (section 11); the interactive API docs are at `http://localhost:3000/api/docs`.

### Only when starting from an empty database

Skip this for the shared dev database; it's already set up.

```bash
pnpm db:migrate     # create the tables (each migration runs in its own transaction)
pnpm db:seed        # participating services (WAH4C, WAH4H, WAH4PCE)
```

### Frontend rules (8 Dec 2026)

The service layer follows the portal's rules (WAH4Security `app/wahrden-ui`). In short:

- **New accounts start as Pending Activation.** The person gets a single-use activation link (stored only as a hash, valid 72 hours) at their personal email and sets their own password. Administrators can resend it. Until an email provider is connected, links go to a stub that logs only the masked address.
- **Sign-in lockout:** 3 failed tries lock the account for 1 minute, and each further lock doubles (capped at 24 hours). Inactive accounts can still sign in.
- **Facility Admins** can onboard people (one at a time, or a checked batch file), remove roles and add Revoke exceptions at their facility (at least one role stays), change account status for people at their facility, see people across their WAH group, and see their own facility's audit log.
- **Requests** need a reason, reviewers must give one to reject or modify, and the requester can cancel while it is Pending.
- **Modules** can be turned on or off for all facilities at once; a module whose setup failed (`ConfigFailed`) can be retried by enabling it again. A new facility starts with its type's modules (`facility_type_modules`, filled by `pnpm db:seed:dev-demo` on dev).
- **Sessions:** Facility Admins can end the sessions of people in their WAH group (not their own, not another administrator's).

All of these are available over HTTP (section 11).

## 5. Tests and checks

```bash
pnpm typecheck      # TypeScript
pnpm lint           # code style
pnpm test           # unit tests (fast, no database)
pnpm test:int       # integration tests (starts its own PostgreSQL 18; takes a few minutes)
```

The integration tests never touch the dev database. They download nothing at run time and need no installed database.

The MongoDB tests (`test/audit/`, plus one infrastructure test) are **skipped** when `mongod` isn't installed; everything else runs. To run it, install MongoDB, or set `MONGOD_BIN` to the full path of `mongod`. To fail instead of skipping, set `REQUIRE_MONGO=1`.

## 6. Windows notes

- **Use a normal terminal, not "Run as Administrator".** PostgreSQL refuses to start for an administrator account, so the integration tests fail in an Administrator terminal.
- **Path with spaces:** cloning into a folder with spaces (for example `C:\Users\Juan Dela Cruz\Documents\WAHrden Backend`) works. If the integration tests still fail to start PostgreSQL, clone into a short path without spaces, such as `C:\dev\wahrden`.
- **PowerShell or Command Prompt** both work with every `pnpm` command in this README. Git Bash and WSL work too.
- **Line endings:** `.gitattributes` keeps files in LF on every machine. If you cloned before it existed and see whole-file changes, run `git add --renormalize .` once (or re-clone).

## 7. macOS / Linux notes

- Use Node 22.9+ (`nvm use` reads `.nvmrc`).
- Nothing else is needed. `mongod` is optional (section 5).

## 8. Troubleshooting

| Error message | Cause | Fix |
|---|---|---|
| `Invalid environment:` followed by `DATABASE_URL: …` | No `.env`, or a value is missing or malformed | Do section 3. Check the file is named exactly `.env`, not `.env.txt` (Windows hides extensions). |
| `bad option: --env-file-if-exists=.env` | Node older than 22.9 | Install Node 22.9 or newer (`node -v`). |
| `spawn mongod ENOENT` | An older checkout that always started MongoDB | Pull the latest branch. MongoDB is now optional for tests. |
| `Execution of PostgreSQL by a user with administrative permissions is not permitted` | The terminal runs as Administrator | Open a normal terminal (section 6). |
| `Ignored build scripts: …` during `pnpm install` | pnpm skipped a package's install step | Pull the latest branch: `pnpm-workspace.yaml` now allows the packages for Windows, macOS and Linux. Then run `pnpm install --frozen-lockfile` again. |
| `ERR_PNPM_LOCKFILE…` / `pnpm: command not found` | Wrong or missing pnpm | Run `corepack enable` (section 1), then `pnpm -v` should print 10.30.1. |
| `ECONNREFUSED` / `password authentication failed` / `getaddrinfo ENOTFOUND` | Wrong database URL, or no network | Re-copy the dev connection strings from the backend owner. Check that the full URL is on one line. |
| `EADDRINUSE: address already in use :::3000` | Another app uses the port | Set `PORT=3001` (or another port) in `.env`. |
| `Cannot find module 'argon2'` or a native-binding error | The install was interrupted, or the Node version changed | Delete `node_modules` and run `pnpm install --frozen-lockfile` again. |

## 9. Other scripts

| Command | What it does |
|---|---|
| `pnpm ops:bootstrap-admin --email <email> --name "<name>"` | Creates the first WAH Central Administrator. It asks for the password (hidden) and never prints it. |
| `pnpm ops:inactivity-job` | The daily 51-day inactivity job |
| `pnpm ops:issue-service-credential WAH4C` | Issues a service credential for a participating app. The secret is shown once; store it safely. |
| `pnpm db:seed:dev-facilities` | Loads the 10 fictional Metro Manila demo facilities, with DOH codes and WAH groups. Dev database only. |
| `pnpm db:seed:dev-demo` | Dev database only, after `db:seed:dev-facilities`. Adds demo modules, roles (Super Admin, Facility Admin, Physician, Nurse, Encoder), module states at three facilities (Enabled, Disabled, ConfigFailed), and people in every account status. It never creates an administrator. Optional: `DEV_SEED_USER_PASSWORD` (12+ characters, read from the environment, never printed) gives the demo people a password; `DEV_SEED_FACILITY_ADMIN_EMAIL` (an existing Facility Admin) adds requests in every state. Safe to run again. |
| `pnpm ops:mongo-setup` | Creates or updates the MongoDB `audit_logs` collection, its validator and indexes (section 10). `--check` reports whether the app's MongoDB user is append-only. |
| `pnpm db:codegen` | Regenerates database types after a schema change |
| `pnpm db:migration:new <name>` | Creates a new migration file |

Regenerating the diagrams needs Graphviz and Python; see [scripts/diagrams/README.md](scripts/diagrams/README.md). On Windows, use `python` or `py` where that file says `python3`.

## 10. MongoDB audit store

Every audited action is stored in MongoDB, database `wahrden_audit` (or `MONGO_DB`), collection `audit_logs`:

- **Denied and failed** actions, and every UC-AGA-07 authorization decision, are written straight to MongoDB. If MongoDB cannot be reached, UC-AGA-07 returns the deny decision (fail closed).
- **Successful** changes are first written to the PostgreSQL `outbox_events` table in the same transaction as the change. A background relay copies them to MongoDB every `AUDIT_RELAY_INTERVAL_MS`. A record is never copied twice, and records wait in the outbox while MongoDB is down.
- The audit review and report use cases (UC-OSO-01, UC-OSO-02) read from MongoDB when `MONGO_URL` is set.

One-time setup on MongoDB Atlas (done by the database owner):

1. **Database Access → Custom Roles:** create a role with only `insert` and `find` on database `wahrden_audit`, collection `audit_logs`.
2. **Database Access → Database Users:** create the app's user with only that custom role.
3. **Network Access:** allow the IP addresses that run the backend.
4. Put the app user's connection string in `.env` as `MONGO_URL`. For the setup step, also set `MONGO_SETUP_URL` to a user that can create collections and indexes (for example an Atlas `dbAdmin` on `wahrden_audit`).
5. Run:

```bash
pnpm ops:mongo-setup
```

```bash
pnpm ops:mongo-setup --check
```

For the portal's audit log, every record also carries `severity` (critical, high, medium, low, info; an interim mapping in `src/common/audit/audit-severity.ts`) and `wah_group` (the WAH group of its facility). UC-OSO-01 can filter by both. Run `pnpm ops:mongo-setup` again after pulling this change so the validator and the two new indexes are in place.

The check must print `OK: the app user is append-only`. The app user must never be allowed to update or delete audit records (rule 5). Connection strings are never printed.


## 11. HTTP API (v1)

Every route is under `/api/v1`. The full list, with request bodies, is in [docs/api/openapi.json](docs/api/openapi.json) and, while the app runs outside production, at `/api/docs`. Regenerate the file after changing a route:

```bash
pnpm api:openapi
```

**Signing in.** `POST /api/v1/auth/sessions` with `{ "email", "password" }` returns `{ token, sessionId, idleExpiresAt, absoluteExpiresAt }`. Send the token on every other call as `Authorization: Bearer <token>`. There are no cookies. When the session has expired or was ended, the API answers `401 { "error": "Unauthenticated", "reason": "InvalidOrExpiredSession" }`; send the user back to sign-in.

**The portal is for administrators only** (owner's decision, 9 Dec 2026). Only a Super Admin (Central scope) or a Facility Admin (at an active facility) gets a portal session. Anyone else who gives the right password gets `403 { "error": "NoPortalAccess" }` and no session; a wrong password is still the generic `401 InvalidCredentials`. Admin status is checked on every request, so a session of someone who is no longer an administrator answers `403 { "error": "Forbidden", "reason": "NoPortalAccess" }`. Regular staff stay in the database and sign in only through their WAH app (below). They set their first password with the activation link and reset it with account recovery, which create no session.

**App sign-in.** A WAH app (WAH4C, WAH4H, WAH4PCE) signs its user in with the same `POST /auth/sessions`, sending its own client credentials as HTTP Basic (`service` in the body is optional and must be that app). Naming an app without its credentials is `401 { "error": "Unauthenticated", "reason": "MissingServiceCredentials" }`. The app session works only for `POST /authorize`, `PATCH /profile` (in `X-User-Session`) and sign-out; every portal route refuses it.

**Errors** always look like `{ "error": "<Code>" }`, sometimes with `fields` (names only, never values), `reason` or `retryAfterSeconds`. No stack traces or database messages are returned.

**Who may call what** is checked on every route (CLAUDE.md section 5). A route with no declaration is refused. Each refusal is audited.

| Area | Routes |
|---|---|
| Sign-in and sessions | `POST /auth/sessions` (sign in), `DELETE /auth/sessions/current` (sign out), `GET /auth/me`, `PUT /auth/password`, `POST /auth/recovery`, `POST /auth/recovery/complete`, `GET /sessions`, `POST /sessions/{id}/terminate` |
| Activation | `POST /activation/open`, `POST /activation` (set the first password), `POST /users/{id}/activation-link` (resend) |
| Users | `GET /users` (filters and paging), `POST /users` (onboard one person with a role), `POST /users/batch` (check or onboard a file's rows), `POST /users/accounts` (account only, or fulfil an approved request), `PATCH /users/{id}/status`, `PATCH /users/{id}/access` (add/remove roles and overrides) |
| Facilities | `GET /facilities`, `GET /facilities/{id}`, `POST /facilities`, `PATCH /facilities/{id}` (details and status) |
| Modules | `GET /modules`, `PUT /modules/{id}/availability` (one facility or all) |
| Roles | `GET /roles` (roles, permissions, holders, grantable lists), `POST /access-model/changes` (create or edit roles and permissions, a role's permissions, grantable lists) |
| Requests | `GET /requests` (queue), `POST /requests/{onboarding,access-change,module-change}`, `POST /requests/{kind}/{id}/review`, `POST /requests/{kind}/{id}/cancel` |
| Audit and reports | `GET /audit` (filters including `severity` and `wahGroup`, cursor paging), `GET /reports/operational?from&to[&format=csv]` (CSV downloads as a file) |
| Participating services | `GET /services` (Super Admin), `POST /authorize` (UC-AGA-07), `PATCH /profile` (UC-IAL-03) |
| Health | `GET /health` |

**Participating services** (WAH4C, WAH4H, WAH4PCE) call `POST /authorize` and `PATCH /profile` with their client credentials as HTTP Basic (`Authorization: Basic base64(clientId:secret)`); a user session is refused there, and service credentials are refused everywhere else except app sign-in (`POST /auth/sessions`). `PATCH /profile` also takes the user's session token in `X-User-Session`. Issue credentials with `pnpm ops:issue-service-credential` (the secret is shown once).

**CORS** allows only the origins in `CORS_ORIGINS` (never `*`). **Rate limits** apply per client address: sign-in 20 per minute, recovery 5 per 5 minutes (completing it 10), activation 10 to 20 per 5 minutes. They are kept in memory, so with several server instances each counts separately.

## 12. Deployment

See [docs/api/DEPLOYMENT.md](docs/api/DEPLOYMENT.md) for hosting options, environment variables and running migrations.
