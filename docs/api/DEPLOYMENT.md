# Deploying the WAHrden API

**Chosen for now (8 Dec 2026): Render, free plan, Singapore, pointed at the Neon DEV database.**
The repository has a ready Blueprint, [`render.yaml`](../../render.yaml). Nobody has created the
Render account yet; the steps below are for the person who owns it.

## Render: step by step

You need about 10 minutes, your GitHub account, and the backend's `.env` file open in an editor.

1. **Sign up** at <https://render.com> with **Sign in with GitHub**.
2. When Render asks for repository access, allow it for **`avfama/WAHrden`** (only that repository is enough).
3. In the Render Dashboard choose **New → Blueprint**.
4. Pick the repository **`avfama/WAHrden`** and the branch **`feat/api-v1`**. Render reads `render.yaml` and shows one web service, `wahrden-api`.
5. Render asks for the two secret values. Copy each from your `.env` file and paste it into Render only (never into chat, issues or commits):
   - `DATABASE_URL`: the line `DATABASE_URL=` (the Neon **dev**, pooled connection string). Not `DATABASE_URL_UNPOOLED`, and never the production one from `.env.local`.
   - `MONGO_URL`: the line `MONGO_URL=` (the append-only `wahrden_app` user).
6. Click **Apply**. The first build takes a few minutes. When it is live, open
   `https://wahrden-api.onrender.com/api/v1/health` (Render shows the exact address at the top of the service page; it may have a suffix). It should say `{"status":"ok"}`.
7. **MongoDB Atlas → Network Access → Add IP Address.** On the Render service page open **Connect → Outbound** and add each IP range listed there. These ranges are shared by Render services in the Singapore region and can change; if audit records stop arriving, check them again. (Fallback: `0.0.0.0/0`, acceptable only because the app user can do nothing but add and read audit records.)
8. Check the API docs at `https://<your service>.onrender.com/api/docs`.
9. Give the frontend team the base URL **`https://<your service>.onrender.com/api/v1`** for the Vercel site.

Every push to `feat/api-v1` redeploys automatically. Migrations are **not** run on deploy: the dev database is already migrated, and the production database needs the lead developers' go-ahead first.

**Free plan:** the service sleeps after 15 minutes without requests, and the next request waits about a minute while it starts. Successful actions waiting in the PostgreSQL outbox are copied to MongoDB when it wakes, so no audit records are lost. The free plan suits demos and frontend development, not production.

### Client address (measured 8 Dec 2026)

On Render, `X-Forwarded-For` ends with: the client's address (added by Cloudflare), then the Cloudflare address (added by Render's edge), then a private address (an internal proxy). So `TRUST_PROXY_HOPS=3`, set in `render.yaml`. With it, audit records and rate limits use the real client address, and anything a client writes into `X-Forwarded-For` itself is ignored. Check: 21 sign-ins within a minute from one computer with a made-up email (for example `test@example.test`); the 21st must be refused with `429`, even when each request sends a different fake `X-Forwarded-For`.

## What the API needs

- **Node.js 22.9 or later** and **pnpm** (`corepack enable`).
- **Build:** `pnpm install --frozen-lockfile && pnpm build`
- **Start:** `pnpm start` (runs `node dist/main.js`). The app listens on `PORT`.
- **Health check path:** `/api/v1/health` (no database call).
- **Outbound access** to the Neon PostgreSQL database and to MongoDB Atlas. Add the host's outbound IP addresses to Atlas **Network Access**.

## Hosting options

| Host | Notes |
|---|---|
| **Render** (Web Service) | Build and start commands as above; health check `/api/v1/health`. The free tier sleeps when idle (the first request after a pause is slow). `TRUST_PROXY_HOPS=3` (measured). |
| **Railway** | Detects Node and pnpm. Set the start command to `pnpm start`. Measure `TRUST_PROXY_HOPS` the same way as on Render. |
| **Fly.io** | Needs a small Dockerfile (Node 22, `pnpm install --frozen-lockfile`, `pnpm build`, `CMD ["node", "dist/main.js"]`) and `fly.toml` with `internal_port` = `PORT`. Measure `TRUST_PROXY_HOPS` the same way as on Render. |
| **Own server** (Cloudflare → Apache2 → Node, per the SRS) | Run with a process manager (systemd or pm2). Two proxies: `TRUST_PROXY_HOPS=2`. |

The rate limiter keeps its counts in memory, so run **one instance** (or add a shared store before scaling out).

## Environment variables

Set these in the host's dashboard as secrets. Never commit them.

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | Usually set by the host |
| `DATABASE_URL` | The **pooled** Neon connection string of the target database |
| `MONGO_URL` | The append-only app user (`insert` and `find` only); see README section 10 |
| `MONGO_DB` | `wahrden_audit` |
| `AUDIT_RELAY_INTERVAL_MS` | `5000` |
| `CORS_ORIGINS` | `https://apc-2026-2027-t1-sf241-g05-wah4secu.vercel.app` (add any other frontend origin, comma separated; https only) |
| `TRUST_PROXY_HOPS` | See the table above |
| `API_DOCS` | Leave empty (docs are off in production) or `1` to publish `/api/docs` |

Never set `WAHRDEN_AUTH_STUB=1` or `RATE_LIMIT_ENABLED=0`; the app refuses to start with them in production.

## Database migrations

Run migrations **before** starting a new version, from a trusted machine or a one-off job. Use the **unpooled** (direct) connection string, because migrations need a session that the pooler does not give:

```bash
DATABASE_URL_UNPOOLED='<direct connection string>' pnpm db:migrate
```

Migrations run one per transaction (`--no-single-transaction`), because some add enum values that must be committed before use.

Seeds: `pnpm db:seed` (participating services) once per new database. The demo seed (`db:seed:dev-demo`) is for the dev database only.

## After the first deploy

1. Create the first WAH Central Administrator with `pnpm ops:bootstrap-admin`, run by the database owner (it is not exposed over HTTP).
2. Issue each participating app's credentials with `pnpm ops:issue-service-credential <CODE>`, and hand the secret over privately (it is shown once).
3. Point the frontend at `https://<host>/api/v1`.
