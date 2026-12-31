# DeployDeck

DeployDeck is a self-hosted mini Vercel for GitHub repositories. Connect a repository, click
**Deploy**, and the portal clones it, optionally runs tests, builds a Docker image, optionally pushes
it to Docker Hub, starts a container on a free host port, and can publish it on a subdomain through
Caddy with automatic HTTPS. A live dashboard shows build logs, container controls, and rollbacks.

```
frontend/   Next.js 15 (App Router), React 19, Tailwind CSS, Framer Motion, Socket.io client
backend/    Express + TypeScript (tsx), dockerode, better-sqlite3, simple-git, Socket.io
data/       SQLite database, deployment logs, and clone workspaces (created at runtime)
```

## Features

- Username/password login with short-lived signed (HS256) tokens.
- Live dashboard with deployment stats, CPU/RAM telemetry, load average, uptime, and Docker health.
- Connect public or private GitHub repositories, either with a GitHub OAuth connection or by URL.
- Multi-stage pipeline: prepare, clone (`--depth 1`), optional tests, `docker build`, optional
  `docker push`, stop the previous container, start the new one on a host port.
- Test failures and command errors stop the pipeline and show the reason in the UI.
- Streaming build logs over Socket.io, plus logs saved to `data/logs/deploy-<id>.log`.
- One-click rollback that relaunches a previous image without rebuilding.
- Container management: start, stop, restart, and delete.
- Per-project environment variables, custom domains, and runtime logs.
- Caddy integration that routes subdomains (for example, `app.yourdomain.com`) to containers.
- Push-webhook deployments with optional HMAC signature verification.
- Real-time toasts and a notification dropdown.

## Verified status

Checked cleanly via CI (Node 22) and local runs: backend and frontend dependencies install,
`npm run typecheck` passes for both, `npm run build` succeeds for the frontend, and `npm test` in
`backend/` covers public auth status, `401` enforcement on protected routes, login `429` rate
limiting, `/api/health` Docker ping checks, and `ENABLE_CADDY=false` skipping Caddy sync.

## Testing & Verification

Run the typechecks, backend test suite, and frontend production build:

```bash
# Backend typecheck and integration tests (uses node:test + tsx)
cd backend
npm run typecheck
npm test

# Frontend typecheck and production build
cd ../frontend
npm run typecheck
npm run build
```

You can also verify login rate limiting manually against a running backend (the 6th failed attempt
within 15 minutes returns HTTP `429`):

```bash
for i in {1..6}; do
  curl -s -o /dev/null -w "Attempt $i -> %{http_code}\n" \
    -X POST http://127.0.0.1:4000/api/auth/login \
    -H "Content-Type: application/json" \
    -d '{"id":"admin","password":"wrong-password"}'
done
```

## Health Check Endpoint

`GET /api/health` is public (no Bearer token required) and checks Docker daemon reachability via
`docker.ping()` with a 2-second timeout without exposing internal Docker error details:

```json
{
  "ok": true,
  "docker": true,
  "time": "2026-12-31T08:30:00.000Z"
}
```

When the Docker daemon is unreachable or times out, `"docker"` is `false`.

## Requirements

- Node.js 20 or newer (CI runs Node.js 22), npm, and git.
- A Linux host (an EC2 instance works well) with Docker Engine running and the Docker CLI installed.
- The backend user must be able to use the Docker socket (`/var/run/docker.sock`), which means being
  in the `docker` group.
- For public subdomains with HTTPS: Caddy, a domain (or DuckDNS subdomain) pointing at the server,
  and ports 80 and 443 open.
- Projects can provide a root `Dockerfile` or custom override; when absent, DeployDeck auto-detects
  supported stacks (Node.js, Next.js, Vite/React SPAs, Python, Go, Rust, Java, PHP, static HTML).
  The app must listen on `0.0.0.0:<containerPort>`.

## Install

```bash
cd backend
npm install

cd ../frontend
npm install
```

If `better-sqlite3` fails to load its native binary, rebuild it:

```bash
cd backend
npm rebuild better-sqlite3
```

## Configure

Create `backend/.env` from the example:

```bash
cd backend
cp .env.example .env
```

At minimum, set these. The backend will not enable login until both admin values are set:

```bash
ADMIN_ID=admin
ADMIN_PASSWORD=use-a-long-random-password
JWT_SECRET=output-of-openssl-rand-hex-32
```

Generate a secret with `openssl rand -hex 32`. If `JWT_SECRET` is left unset, the backend creates one
and stores it in `data/`.

## Run in development

Use two terminals:

```bash
# terminal 1
cd backend
npm run dev               # API + Socket.io on 0.0.0.0:4000

# terminal 2
cd frontend
npm run dev               # Next.js on 0.0.0.0:3000
```

Open `http://<server-ip>:3000` and log in with `ADMIN_ID` and `ADMIN_PASSWORD`. The frontend finds the
API on port 4000 automatically from the browser's hostname. To point it at a different backend URL,
set `NEXT_PUBLIC_API_URL` before building:

```bash
# frontend/.env.local
NEXT_PUBLIC_API_URL=http://203.0.113.10:4000
```

## Production

```bash
cd frontend
npm run build
npm run start             # Next.js on 0.0.0.0:3000

cd ../backend
npm run typecheck
npm run start             # tsx server.ts on 0.0.0.0:4000
```

For a long-running deployment, manage both processes with `systemd` or PM2. Put Caddy or Nginx in
front of the portal if you want HTTPS, and make sure WebSocket upgrades are forwarded for Socket.io.

## Networking and firewall

Allow these inbound ports in your security group:

| Port | Purpose |
| --- | --- |
| 22 | SSH |
| 80, 443 | HTTP/HTTPS through Caddy (for published apps) |
| 3000 | Web portal (restrict to your IP, or proxy it) |
| 4000 | API and Socket.io (restrict to your IP, or proxy it) |
| 8001-8010 | Deployed containers (`PORT_RANGE_START` to `PORT_RANGE_END`) |

Install Docker on the host and grant access to the deployment user:

```bash
sudo apt-get update && sudo apt-get install -y docker.io git
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
# log out and back in, then verify
docker version
```

## Public subdomains with Caddy

When a project is deployed, DeployDeck can rewrite the Caddy configuration so each app gets its own
hostname that forwards to its host port. Relevant variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `BASE_DOMAIN` | empty | Base domain for generated app hostnames |
| `ENABLE_HTTPS` | `true` | Set `false` to serve plain HTTP |
| `CADDYFILE_PATH` | `/etc/caddy/Caddyfile` | Caddyfile the backend updates |
| `CADDY_ADMIN_URL` | `http://127.0.0.1:2019` | Caddy admin API |
| `CADDY_PORTAL_PORT` | `3000` | Port where the portal runs, for the portal's own route |

Set `ENABLE_CADDY=false` if you don't use Caddy and the sync is skipped entirely. Otherwise the sync uses the Caddy admin API when available, then falls back to reloading with systemd, and
finally to writing the file only. Check the deployment log if a route doesn't appear.

## GitHub integration

### Connecting repositories

You can connect a repository in two ways:

- **GitHub OAuth:** set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `GITHUB_CALLBACK_URL`
  (for example `https://deploy.example.com/api/github/callback`). There is no default domain. The
  callback URL must match the OAuth app's callback exactly.
- **Repository URL:** paste a GitHub HTTPS URL. Public repositories need no credentials. For private
  repositories, configure a read-only credential helper for the backend user:

```bash
git config --global credential.helper store
git clone https://github.com/owner/private-repo.git /tmp/verify-clone
rm -rf /tmp/verify-clone
```

Set `GITHUB_TOKEN` in `backend/.env` to a read-only token. This raises the API rate limit from 60
to 5,000 requests per hour and makes commit lists work for private repositories.

### Push webhook

1. In your repository, go to **Settings → Webhooks → Add webhook**.
2. Payload URL: `http://<server-ip>:4000/api/webhooks/github` (or your HTTPS domain).
3. Content type: `application/json`.
4. Select the **push** event.
5. If you set `GITHUB_WEBHOOK_SECRET`, enter the same value in GitHub and restart the backend.

Two endpoints exist:

- `POST /api/webhooks/github`: the global endpoint, which matches the repository to a project.
- `POST /api/webhooks/github/:projectId`: a per-project endpoint with its own generated secret, which is
  shown in the project's settings. Use this one when you have several projects.

Only pushes to the project's tracked branch trigger a deployment. A push that arrives while a
deployment is already running is accepted and ignored.

### Docker Hub

Set the optional **Docker Hub image** field to `username/app`. Each build is tagged
`username/app:v<deploymentId>` and pushed. Log in once on the host:

```bash
docker login
```

Credentials are stored by Docker for the backend user, so don't put registry passwords in `.env`.
Projects without a Docker Hub image skip the push step.

## Pipeline and data

Each deployment runs these stages, logged as `[1/7]` to `[7/7]`:

1. Prepare the workspace
2. Clone the repository
3. Run tests (optional)
4. Build the Docker image
5. Push to Docker Hub (optional)
6. Stop the previous container
7. Start the new container and check that it stays running

The pipeline stops at the first failure. Output goes to three places: the log file at
`data/logs/deploy-<id>.log`, the live Socket.io stream (`deployment:log`), and the SQLite record in
`data/portal.db`.

Containers are labeled `devportal.managed`, `devportal.project`, and `devportal.deployment`, and run
with `--restart unless-stopped`.

Rollback picks a previous successful deployment, stops the project's current container, allocates a
new host port, and starts the saved image. No rebuild happens.

## Environment variables (backend)

All variables are optional except the admin credentials for login. Defaults are in
`backend/.env.example`.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | API and Socket.io port (always binds `0.0.0.0`) |
| `ADMIN_ID` | empty | Login username (required for login) |
| `ADMIN_PASSWORD` | empty | Login password (required for login) |
| `JWT_SECRET` | auto-generated | Signing key for login tokens |
| `AUTH_TOKEN_TTL_SECONDS` | `3600` | Login token lifetime |
| `REGISTRATION_CODE` | empty | Invite code required to register new accounts |
| `DATA_DIR` | `../data` | Runtime data root |
| `DATABASE_PATH` | `<DATA_DIR>/portal.db` | SQLite database file |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | Docker daemon socket |
| `PORT_RANGE_START` | `8001` | First host port for app containers |
| `PORT_RANGE_END` | `8010` | Last host port for app containers |
| `GITHUB_TOKEN` | empty | GitHub API token (rate limit and private repos) |
| `GITHUB_CLIENT_ID` | empty | GitHub OAuth app client ID |
| `GITHUB_CLIENT_SECRET` | empty | GitHub OAuth app client secret |
| `GITHUB_CALLBACK_URL` | empty | OAuth callback URL (required for OAuth) |
| `GITHUB_WEBHOOK_SECRET` | empty | Verify webhook signatures when set |
| `GITHUB_CACHE_TTL_MS` | `60000` | Commit cache lifetime |
| `KEEP_WORKSPACES` | `false` | Keep cloned repos after deployment (for debugging) |
| `BASE_DOMAIN` | empty | Base domain for app subdomains |
| `ENABLE_HTTPS` | `true` | Enable HTTPS for generated routes |
| `ENABLE_CADDY` | `true` | Set `false` on hosts without Caddy to skip all Caddyfile writes and reloads |
| `CADDYFILE_PATH` | `/etc/caddy/Caddyfile` | Caddyfile location |
| `CADDY_ADMIN_URL` | `http://127.0.0.1:2019` | Caddy admin API |
| `CADDY_PORTAL_PORT` | `3000` | Portal port in Caddy routes |

Frontend:

| Variable | Description |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Optional build-time backend URL. Leave unset to use `<hostname>:4000` automatically. |

## Security

- Most API routes require a valid Bearer token. These routes are public by design: `/api/health`,
  `/api/auth/status`, `/api/auth/login`, `/api/auth/register`, the GitHub OAuth callback, `/api/webhooks/*`, and
  `/api/analytics/collect`. Registration should be disabled or protected with `REGISTRATION_CODE`
  in production. Webhooks should always have `GITHUB_WEBHOOK_SECRET` set.
- **Login rate limit:** `POST /api/auth/login` and `POST /api/auth/register` allow at most **5 failed
  attempts per IP per 15 minutes** (`skipSuccessfulRequests: true`). Exceeding the limit returns HTTP
  `429` with `{"error": "Too many login attempts. Try again later."}`.
- Set a strong `ADMIN_PASSWORD` and `JWT_SECRET`, and never commit `.env`.
- The backend can start and delete containers through the Docker socket, which is effectively
  root-level access on the host. Run it as a dedicated user, keep `data/` readable only by that user,
  and don't run untrusted workloads on the same host.
- Restrict ports 3000 and 4000 to trusted IPs, or serve them only through HTTPS.
- Use `GITHUB_WEBHOOK_SECRET` for any internet-reachable deployment.

## Troubleshooting

- **Docker unavailable:** start the daemon (`sudo systemctl start docker`) and confirm the backend
  user is in the `docker` group. The UI keeps working and shows the error.
- **`docker: command not found`:** install the Docker CLI and restart the backend so it picks up
  `PATH`.
- **Container exits right away:** make sure the app listens on `0.0.0.0`, not `127.0.0.1`, and on the
  configured container port. The deployment log shows the exit code.
- **Port already in use:** widen `PORT_RANGE_START`/`PORT_RANGE_END`, or stop whatever is using the port.
- **GitHub connect says "not configured":** set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and
  `GITHUB_CALLBACK_URL` in `backend/.env`, then restart the backend.
- **Login fails or is disabled:** check that `ADMIN_ID` and `ADMIN_PASSWORD` are set in `backend/.env`,
  then restart the backend.
- **No commits shown:** GitHub's anonymous rate limit was hit. Set `GITHUB_TOKEN`.
- **Webhook returns 401:** `GITHUB_WEBHOOK_SECRET` doesn't match GitHub's secret, or a proxy changed
  the request body.
- **Frontend can't reach the API:** open port 4000 and check `http://<server-ip>:4000/api/health`.
  Behind a reverse proxy, set `NEXT_PUBLIC_API_URL` and rebuild the frontend.
- **Caddy warnings in the log on a host without Caddy:** set `ENABLE_CADDY=false`.
- **App subdomain doesn't resolve or doesn't get a certificate:** check that DNS points to the server,
  that ports 80 and 443 are open, and the Caddy logs (`journalctl -u caddy`).
