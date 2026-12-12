# DeployDeck — Self-Hosted CI/CD Deployment Portal

DeployDeck is a self-hosted mini Vercel for GitHub repositories. Connect a repository, click
**Deploy latest**, and the portal clones it, optionally runs tests, builds a Docker image, optionally
pushes it to Docker Hub, and starts a container on the next free host port. A live dashboard, build
logs, container controls and rollbacks tie it together.

```
frontend/   Next.js 15 (App Router) + Tailwind + Framer Motion + Socket.io client
backend/    Express + TypeScript (tsx) + Dockerode + better-sqlite3 + simple-git + Socket.io
data/       SQLite database, deployment logs and temporary clone workspaces (created at runtime)
```

## Features

- Live dashboard with deployment KPIs, CPU/RAM telemetry, load average, uptime and Docker health.
- Connect public or private GitHub repositories; the latest five commits are fetched from GitHub.
- Seven-stage pipeline: prepare → clone `--depth 1` → optional tests → `docker build` → optional
  `docker push` → stop previous container → start new container on host port `8001+`.
- Test failures and every command error abort the pipeline and show the reason in the UI.
- Streaming build logs over Socket.io plus persisted logs at `data/logs/deploy-<id>.log`.
- One-click rollback that relaunches a previous image without rebuilding.
- Container inventory with start, stop, restart and force delete actions.
- Real-time success/failure toasts and a persistent notification dropdown.
- Dynamic API discovery from the browser hostname; no hardcoded `localhost` addresses.

## Requirements

- Node.js 20 or newer, npm, and git.
- Linux host (an EC2 instance is ideal) with Docker Engine running and the Docker CLI installed.
- The backend user must be able to access `/var/run/docker.sock` (membership in the `docker` group).
- A repository with a `Dockerfile` at its root. The application inside the container must listen on
  `0.0.0.0:<containerPort>` (configured per project, default `3000`).

## Install

```bash
cd backend
npm install

cd ../frontend
npm install
```

If `better-sqlite3` fails to load its native binary (some npm versions block install scripts):

```bash
cd backend
npm install-scripts approve better-sqlite3   # only if your npm uses allow-scripts
npm rebuild better-sqlite3
```

## Run in development

Use two terminals:

```bash
# terminal 1
cd backend
cp .env.example .env      # optional
npm run dev               # API + Socket.io on 0.0.0.0:4000

# terminal 2
cd frontend
npm run dev               # Next.js on 0.0.0.0:3000
```

Open `http://<server-ip>:3000`. The frontend talks to `http://<server-ip>:4000` automatically. If
the backend is exposed under a different URL, set `NEXT_PUBLIC_API_URL` before building:

```bash
# frontend/.env.local (or export it before npm run build)
NEXT_PUBLIC_API_URL=http://203.0.113.10:4000
```

## Production build

```bash
cd frontend
npm run build
npm run start            # serves on 0.0.0.0:3000

cd ../backend
npm run typecheck
npm run start            # tsx server.ts on 0.0.0.0:4000
```

For a persistent deployment, run both processes under `systemd` or a process manager (PM2,
`docker compose`, etc.) and put Nginx / Caddy in front of port 3000 if you need HTTPS. WebSockets
must be allowed for Socket.io when a reverse proxy is used.

## EC2 / firewall

Allow these inbound ports in the security group:

| Port | Purpose |
| --- | --- |
| 22 | SSH |
| 3000 | Web portal |
| 4000 | API and Socket.io |
| 8001–8010 | Deployed application containers (`PORT_RANGE_START`–`PORT_RANGE_END`) |

Install Docker on the host and give the deployment user access:

```bash
sudo apt-get update && sudo apt-get install -y docker.io git
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
# sign out and back in, then verify
docker version
docker run --rm hello-world
```

The backend uses `dockerode` for daemon access and calls the Docker CLI for `build`, `tag` and
`push`, so both the daemon and `docker` must be on the backend host's `PATH`.

## Security

DeployDeck is a trusted-admin control plane and has **no built-in login**. Do not expose ports 3000
or 4000 directly to the public internet without protection. Use one or more of:

- restrict the EC2 security group to your IP / VPN,
- put the UI behind an authenticating reverse proxy or an identity-aware proxy,
- terminate TLS at Nginx/Caddy and forward WebSocket upgrades for Socket.io.

The API can start, stop and delete containers with the Docker permissions of the backend user. Run
it as a dedicated user in the `docker` group, keep `data/` readable only by that user, and do not
share the host with untrusted workloads. Webhook signature verification is optional but strongly
recommended for any internet-reachable deployment.

## GitHub integration

### Latest commits

Set `GITHUB_TOKEN` in `backend/.env` to raise the REST API rate limit from 60 to 5,000 requests per
hour. A classic read-only token (`public_repo` for public repositories, `repo` for private ones) or a
fine-grained read-only token is sufficient. Without a token, public repository commit metadata still
works within the anonymous limit.

Git clone itself uses the host's git configuration. The connection form accepts GitHub HTTPS URLs
and normalizes them to `https://github.com/owner/repo`. For private repositories, configure a
credential helper for the backend user with a read-only PAT:

```bash
# run as the user that starts DeployDeck
git config --global credential.helper store
git clone https://github.com/owner/private-repo.git /tmp/verify-clone
# enter username + token when prompted, then remove /tmp/verify-clone
```

The token can also be supplied in the clone URL as
`https://<token>@github.com/owner/repo.git`, but storing it in `.env` or the database is not
recommended. Public repositories need no credentials.

### Push webhook

1. Open the repository on GitHub → **Settings → Webhooks → Add webhook**.
2. Payload URL: `http://<server-ip>:4000/api/webhooks/github`.
3. Content type: `application/json`.
4. Select the **push** event.
5. If `GITHUB_WEBHOOK_SECRET` is set in `backend/.env`, enter the same value as the webhook secret
   and restart the backend. Signatures are verified with HMAC SHA-256.

Only pushes to the branch tracked by the project trigger a deployment. Pushes while a deployment is
running are acknowledged with `202` and ignored.

### Docker Hub push

To publish images, set the optional **Docker Hub image** field to `username/app` (lowercase, no tag).
The pipeline tags the build as `username/app:v<deploymentId>` and pushes it. Authenticate the host
once:

```bash
docker login
```

`docker login` persists credentials for the backend user; do not put registry passwords in `.env`.
Repositories without a Docker Hub image simply skip the push stage.

## Pipeline and data

The pipeline fails fast when Docker is unavailable, a test command exits non-zero, the image build
fails, the registry push fails, or the new container exits immediately. Each stage is numbered
`[1/7]`…`[7/7]` and written to:

- the deployment log file: `data/logs/deploy-<id>.log`
- the live Socket.io stream (`deployment:log`)
- the SQLite deployment record (`backend/../data/portal.db`)

Host ports are allocated from `PORT_RANGE_START` to `PORT_RANGE_END`; the range must not overlap the
portal's own ports. Containers are started with `--restart unless-stopped` semantics and labeled
`devportal.managed`, `devportal.project` and `devportal.deployment`.

Rollback selects a previous successful deployment, stops the project's current containers, allocates
a fresh host port, starts the saved image, and updates the project's live deployment. No rebuild is
performed.

## Environment variables (backend)

All values are optional; defaults are shown in `backend/.env.example`.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | API / Socket.io port; always binds `0.0.0.0` |
| `DATA_DIR` | `../data` | Runtime data root |
| `DATABASE_PATH` | `<DATA_DIR>/portal.db` | SQLite database file |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | Docker daemon socket |
| `PORT_RANGE_START` | `8001` | First host port for deployed containers |
| `PORT_RANGE_END` | `8010` | Last host port for deployed containers |
| `GITHUB_TOKEN` | empty | GitHub REST API token |
| `GITHUB_WEBHOOK_SECRET` | empty | Verify GitHub webhook signatures when set |
| `GITHUB_CACHE_TTL_MS` | `60000` | Commit metadata cache lifetime |
| `KEEP_WORKSPACES` | `false` | Keep cloned repositories after a deployment |

Frontend:

| Variable | Description |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Optional build-time backend URL override. Leave unset to resolve at runtime from `window.location.hostname:4000`. |

## API overview

```
GET    /api/stats
GET    /api/projects
POST   /api/projects
DELETE /api/projects/:id
GET    /api/projects/:id/commits
POST   /api/projects/:id/deploy
GET    /api/deployments?limit=100
GET    /api/deployments/:id/logs
POST   /api/deployments/:id/rollback
GET    /api/containers
POST   /api/containers/:id/start|stop|restart
DELETE /api/containers/:id
GET    /api/notifications
POST   /api/notifications/:id/read
POST   /api/notifications/read-all
DELETE /api/notifications
GET    /api/settings
POST   /api/webhooks/github
```

Socket.io events: `stats`, `deployment:update`, `deployment:log`, `containers:changed`,
`notification`, `notifications:cleared`, `server:hello`.

## Troubleshooting

- **Docker engine unavailable** — start the daemon (`sudo systemctl start docker`) and ensure the
  backend user is in the `docker` group. The UI shows the daemon error and remains usable.
- **`Command not found: docker`** — install the Docker CLI on the host and restart the backend so it
  inherits the updated `PATH`.
- **Container exits immediately** — confirm the app binds `0.0.0.0`, not `127.0.0.1`, and uses the
  configured container port. The deployment log reports the exit code.
- **Port already in use** — widen `PORT_RANGE_START`/`PORT_RANGE_END` or stop the process occupying
  the port; the allocator also checks running containers.
- **No commits shown** — GitHub's anonymous API limit was reached; set `GITHUB_TOKEN`.
- **Webhook 401** — `GITHUB_WEBHOOK_SECRET` does not match the GitHub secret, or the raw body was
  altered by a proxy.
- **Frontend cannot reach API** — open port 4000 in the security group, and verify
  `http://<server-ip>:4000/api/health`. If using a reverse proxy, set `NEXT_PUBLIC_API_URL` and
  rebuild the frontend.
