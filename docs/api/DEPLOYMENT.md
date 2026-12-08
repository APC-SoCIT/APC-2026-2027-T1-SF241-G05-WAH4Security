# Deploying the WAHrden API

No hosting account has been created. This note lists what any host needs; the team picks the host.

## What the API needs

- **Node.js 22.9 or later** and **pnpm** (`corepack enable`).
- **Build:** `pnpm install --frozen-lockfile && pnpm build`
- **Start:** `pnpm start` (runs `node dist/main.js`). The app listens on `PORT`.
- **Health check path:** `/api/v1/health` (no database call).
- **Outbound access** to the Neon PostgreSQL database and to MongoDB Atlas. Add the host's outbound IP addresses to Atlas **Network Access**.

## Hosting options

| Host | Notes |
|---|---|
| **Render** (Web Service) | Build and start commands as above; health check `/api/v1/health`. The free tier sleeps when idle (the first request after a pause is slow). One proxy: `TRUST_PROXY_HOPS=1`. |
| **Railway** | Detects Node and pnpm. Set the start command to `pnpm start`. One proxy: `TRUST_PROXY_HOPS=1`. |
| **Fly.io** | Needs a small Dockerfile (Node 22, `pnpm install --frozen-lockfile`, `pnpm build`, `CMD ["node", "dist/main.js"]`) and `fly.toml` with `internal_port` = `PORT`. One proxy: `TRUST_PROXY_HOPS=1`. |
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
