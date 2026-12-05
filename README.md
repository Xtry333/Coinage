# Coinage App

Coinage is a personal project for keeping track of all expenses and incomes for multiple accounts.

## Core Libraries

- NX
- Angular
- NestJS
- TypeScript

### Supported toolchain

- Node.js 26.x, Yarn 4.18.1 (pinned in `package.json`)
- Nx 24.0.5 and Angular 22.2.x
- TypeScript 6.0.3: Angular 22 requires `>=6.0 <6.1`, so TypeScript 7 is not compatible yet.
- NestJS 11.2.8: `@nx/nest` 24.0.5 requires NestJS `>=10 <12`; upgrade to NestJS 12 only after Nx declares support.
- TypeORM stays on the latest 0.3.x release to satisfy `typeorm-naming-strategies`. Tailwind CSS 4.3.x uses its PostCSS integration; ESLint 9 and Stylelint 17 match their plugins' supported ranges.

Dependencies are selected for compatibility, not by blindly installing every package's latest major. The unused Angular-17-only `ngx-popperjs` and obsolete lint/format adapters have been removed.

Validate both applications with `yarn nx run-many --target=typecheck`, and build them with `yarn nx run-many --target=build --configuration=production`. Nx's Jest, ESLint, Cypress, and API webpack targets use the Nx 24 inference plugins rather than the removed executors. Angular's existing zone-based change detection is explicitly retained.

The webapp uses `@angular/build:application` and the Vite-based `@angular/build:dev-server`. Browser output remains directly in `dist/packages/coinage-webapp` (without a `browser/` subdirectory) for the nginx image. Development requests under `/api`, `/ws`, and `/socket.io` are proxied to the configured API port, including nested paths and query strings.

Tailwind is configured in `packages/coinage-webapp/src/styles.css`: `@theme` defines the primary colors, `@plugin` enables form styling, and `@source` includes shared libraries alongside automatic app-source detection. Component styles using `@apply` are plain CSS with an `@reference` to that entry point; unrelated Sass styles remain supported. Tailwind 4 requires Chrome 111+, Safari 16.4+, or Firefox 128+.

## Features

Currently Coinage supports limited features:

- Run in dockerized environment (3 containers)
- Run in development mode (no docker)
- Possibility to add contractors
- Possibility to add categories
- Possibility to add transfers from and to contractors
- Possibility to add multiple accounts (currently only through database)
- Virtual accounts (currently only through database)
- Dashboard with all accounts and their balances for active user, with short summary of all recent transfers
- Overall monthly spendings and incomes
- Receipts for expenses that are not yet paid or partially paid
- Notifications
- Internal transfers between accounts

## Planned features

Features planned for the future (far or near):

- Possibility to add multiple currencies
- Possibility to add create transactions across multiple currencies
- Summarize all expenses and incomes for each contractor
- Notify users about upcoming payments
- Adding testing to every component

## Quick Start

For the hybrid development setup (Option A), Docker runs PostgreSQL and Node/Nx/Angular run natively for fast file watching. Install Node.js 26.x and run from the project root. Node 26 does not bundle Corepack; install it once if it is not already available:

```powershell
npm install --global corepack@0.36.0
corepack enable
```

Set `COINAGE_ADMIN_USERNAME` and a unique `COINAGE_ADMIN_PASSWORD` in `.env` before the first database migration. The migration creates/promotes that system user once; changing the password in `.env` later does not reset it. Passwords are stored as salted scrypt hashes.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.template .env }
corepack yarn install --immutable
docker compose -p coinage-postgres-dev -f docker-compose.dev.yml up -d --wait
corepack yarn migration:run
corepack yarn dev
```

With the default ports, open <http://localhost:4200>. The API is available at <http://localhost:3333/api>. Frontend and API edits are watched natively; no container rebuild/recreation is needed.

### ChatGPT subscription feasibility check

Receipt processing supports `RECEIPT_AI_PROVIDER=lmstudio` (default) or `ollama`. ChatGPT receipt processing is gated on verifying OpenAI's Sign in with ChatGPT plan usage on the intended account and private runtime.

1. In [ChatGPT Settings → Usage](https://chatgpt.com/settings/usage), verify that app credit use and automatic credit purchases are disabled for subscription-only testing. Check whether the account and workspace allow apps to use the plan.
2. From an interactive terminal on the browser machine, run `node tools/chatgpt-feasibility.cjs --run`. Authorize **Coinage** in the system browser and choose model slugs from the returned catalog. The check sends a text marker, a fabricated Polish receipt image, and a separate strict JSON Schema request. It uses no API key and does not access the Coinage database or uploads.
3. For the private Pi host check, copy only `tools/chatgpt-feasibility.cjs` to the intended Pi account with Node 26 available over SSH. Verify the SSH host key and key-based login before running the probe. From the browser machine, run both checks in one grant:

    ```sh
    node tools/chatgpt-feasibility.cjs --run --pi admin@coinage-pi --pi-script /home/admin/chatgpt-feasibility.cjs
    ```

    The Pi gets its own persistent host ID before authorization. The selected temporary registration passes over SSH in memory and expires without being refreshed; the probe does not add a credential mount or listener to the deployment. A successful Pi host probe does not establish approval for a hosted service or verify the production container runtime.

4. Verify attribution to your plan and absence of credit charges in **Settings → Usage**, then remove the temporary Coinage connection in ChatGPT settings. Record the platform, models, and outcome of each check without saving tokens or provider response bodies. If plan permission is denied, keep using a local provider.

### Managed receipt jobs

Open **Jobs** in the header to inspect attempts, cancel processing or resume a receipt from its saved extraction. Receipt processing is the first managed job type. The gateway's diagnostic pings, interactive transfer confirmation and deployment/backup scripts are outside this queue. By default the API runs one receipt and one inference request at a time. No additional service is needed.

Receipts remain shared as before; job history and controls belong to the initiating Coinage user. `JOBS_ADMIN_USER_ID` selects the installation operator; when unset, the configured bootstrap system user (`COINAGE_ADMIN_USERNAME`) is used. **Pause** stops new claims. **Pause and cancel** aborts active requests and persists the pause until explicitly resumed. Operators control the installation; other users control their own queue. Closing the browser does not stop work. Job and receipt updates use authenticated HTTP polling. Aborting a local request does not prove that Ollama or LM Studio stopped computing: an interrupted call shows *remote stop unconfirmed*. Missing token reports mean unknown usage. No separately billed fallback is used.

Production (including Pi) applies the job migration on startup; native development uses `yarn migration:run`. Existing pending/extracted receipts require operator review before processing, and abandoned processing is marked interrupted. A successful extraction is retained when matching fails or is cancelled. Full reprocess explicitly discards AI data; confirmed transfers cannot be reprocessed. `job`, `job_attempt` and `job_queue` live in the existing PostgreSQL backup; Pi uploads remain under `data/uploads`. On restart, only expired leases are recovered, without replaying uncertain requests.

| API `.env` setting | Default | Range / meaning |
|---|---:|---|
| `JOBS_ENABLED` | `true` | `false` disables claims; queue controls and history remain available |
| `JOBS_MAX_CONCURRENT` / `JOBS_LOCAL_CONCURRENT` | 1 / 1 | 1–16 concurrent jobs; 1–8 concurrent jobs/requests per local provider |
| `JOBS_POLL_INTERVAL_MS` | 3000 | 100–60000; enqueue and resume also wake the worker |
| `JOBS_HEARTBEAT_MS` / `JOBS_LEASE_MS` | 5000 / 30000 | heartbeat 100–60000; lease at least twice heartbeat, at most 600000 |
| `JOBS_DEADLINE_MS` | 600000 | 1000–86400000 from first claim, including automatic retries |
| `JOBS_MAX_ATTEMPTS` / `JOBS_REQUEST_BUDGET` | 3 / 100 | 1–10 attempts / 1–10000 local inference admissions per job |
| `OLLAMA_TIMEOUT_MS` / `OLLAMA_RESOLVE_TIMEOUT_MS` | 600000 / 120000 | 1–86400000; extraction / matching hard request limits for both local providers |
| `LM_STUDIO_IDLE_TIMEOUT_MS` | 120000 | 1–86400000; separate inactivity limit, including response headers |
| `JOBS_HISTORY_RETENTION_DAYS` | 90 | 1–3650; pruning terminal attempts/jobs does not remove receipts |

The job deadline and request limits apply together; the first expiry wins. Only transient transport/server errors back off automatically. A provider limit, credentials failure or unresponsive cancelled request pauses that provider. Fix the cause before resuming in Jobs. Budget exhaustion requires explicit continuation with a new budget, and changed provider settings require approval for an existing job. On native or ARM64 installations, verify remote stop only by opting into a small test receipt and checking the installed server's own generation telemetry after cancellation.

The PostgreSQL concurrency and recovery tests use a unique disposable schema: set `COINAGE_JOBS_DB_TEST=1` and the test database's `COINAGE_POSTGRES_*` connection settings when running `yarn nx test coinage-api`.

### Ports

Set ports in the project root's `.env` (or the Pi deployment folder's `.env`). Shell environment variables take precedence. Missing or empty values retain these defaults:

| Variable                | Default | Native development                                                   | Docker / Pi bundle                                                                                        |
| ----------------------- | ------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `COINAGE_WEBAPP_PORT`   | `4200`  | Angular dev-server port                                              | Published web port; nginx keeps port `80` inside its container                                            |
| `COINAGE_API_PORT`      | `3333`  | API listener and REST/WebSocket proxy target                         | API listener and nginx upstream; local Docker publishes this same port, while the Pi API remains internal |
| `COINAGE_POSTGRES_PORT` | `5432`  | API/TypeORM database connection and Docker database's published port | Published database port; container-to-container connections always use PostgreSQL's internal `5432`       |

For example:

```dotenv
COINAGE_WEBAPP_PORT=14200
COINAGE_API_PORT=13333
COINAGE_POSTGRES_PORT=15432
```

The webapp is then at `http://localhost:14200`, and the native/local-Docker API is at `http://localhost:13333/api`. The frontend uses same-origin URLs, so REST and WebSocket traffic follows the configured proxy automatically; no browser build contains `.env` or secrets.

`yarn dev`, `yarn dev:webapp`, and `yarn nx serve coinage-webapp` use the same environment-aware launcher in development and production configurations. `serve-angular` is the underlying Angular implementation target. An explicit `--port` overrides the native frontend port. Cypress's default base URL also follows `COINAGE_WEBAPP_PORT`; an explicit Cypress base URL can override it. The native API/proxy retain `PORT` as a legacy fallback only when `COINAGE_API_PORT` is missing or empty; Compose sets `COINAGE_API_PORT` explicitly to keep the API and nginx aligned.

Restart native servers after changing ports. Recreate Docker containers with `yarn docker:up`, or rerun `sh start.sh` on the Pi. The first update to this port-aware version requires rebuilt API/web images (or a new Pi bundle); later port-only edits do not require rebuilding images. API and native web ports must be integers from `1` to `65535`.

If you change `package.json` or `yarn.lock`, install the updated dependencies on the host, then restart `corepack yarn dev`:

```powershell
corepack yarn install --immutable
```

PostgreSQL 18 data is stored under the project-local `data/pg/` directory (ignored by Git); the native API writes receipt files under the project-local `uploads/` directory. All Docker stacks use `data/pg/` for PostgreSQL and `data/uploads/` for receipts. The API's internal container path remains `/app/api/uploads` so stored receipt paths stay valid. The image-based stack requires `.env` before starting. Existing installations must follow the [one-time storage migration](docker/pi-README.md#one-time-storage-migration) before using the new paths.

If your development database used the external `coinage_data` volume, changing to `data/pg/` does **not** copy that database. Back up the old database, stop its container, and explicitly migrate/restore it to the bind mount before starting the updated stack. Keep the old volume until the restored database has been verified; do not run `docker volume rm` or `down -v` as part of this switch.

Stop `corepack yarn dev` with Ctrl+C, then stop PostgreSQL without deleting its data:

```powershell
  docker compose -p coinage-postgres-dev -f docker-compose.dev.yml down
```

PostgreSQL data remains in `data/pg/` after stopping. Back it up before manually removing it to reset the database. The image-based stack remains available with `corepack yarn build` followed by `corepack yarn docker:up`. Local, dev, and Pi Compose files use the same paths; do not run multiple database containers against the same `data/pg/` concurrently.

## Docker builds and Raspberry Pi deployment

### Build locally

```bash
yarn build:apps  # Production API/webapp artifacts only; no Docker required
yarn build       # Production app builds, then native-platform images loaded into Docker
yarn docker:up   # Run the local image-based stack using .env
```

Docker targets depend on the corresponding Nx production builds. A build failure stops the Docker step; valid cached app outputs are restored before packaging. `libs/common` and `libs/interfaces` are registered Nx projects, and source dependency analysis is enabled, so shared-library changes invalidate app caches and participate in affected builds. The existing `@app/common-units` entry point is a separate, non-Angular Nx project within `libs/common`, keeping Angular dependencies out of the API's deployment manifest. Build hashes also include installed dependency versions.

The API build emits a production `package.json` and pruned `yarn.lock`. Its multi-stage Dockerfile installs those dependencies on the target Linux architecture, then copies them into a slim runtime image. Host `node_modules`, frontend tooling, and the dependency-install stage are not shipped as part of the runtime. The web image serves the compiled Angular files through nginx. The Dockerfiles package prebuilt artifacts; use the Yarn/Nx targets rather than building Dockerfiles against an old `dist/` directory.

Local builds load only `coinage-api:latest` and `coinage-webapp:latest`, matching `docker-compose.yml`. `yarn docker:buildx` builds/loads ARM64 images locally; individual image variants are `yarn docker:buildx-api` and `yarn docker:buildx-webapp`. Cross-building ARM64 on an AMD64 machine requires emulation or a native ARM64 builder. `yarn build:docker --dry-run` still runs the Nx app builds, but only prints Docker commands without building images.

Regression tests run with `yarn nx test coinage-tools`. `yarn test:docker` additionally validates local, development, and Pi Compose configuration, secret requirements, and storage paths using the Docker CLI (no daemon or containers required).

### Build a transfer bundle for your Pi

Run one command on the PC:

```bash
yarn build:pi
```

This builds both apps in production mode, builds their `linux/arm64` Docker images, pulls the ARM64 PostgreSQL image, and exports everything into **`dist/coinage-pi/`**:

```text
coinage-pi/
  images.tar       # API, webapp, and PostgreSQL images
  compose.yaml     # Standalone Compose configuration
  start.sh         # Check transfer, import images, and start Compose
  backup.sh        # Stop services, ZIP data/, and restart previously running services
  SHA256SUMS       # Transfer integrity checks
  README.md
```

Manually transfer these six files into your Pi's deployment folder. **Keep the `.env` already present there**, along with the database, uploads, and backups. Merge the files into the folder; do not replace/delete the entire deployment directory. No `.env`, database contents, receipts, source checkout, or production secrets are included in the bundle. Only the build machine needs internet access; the Pi gets all three images from the archive.

On the Pi, run from the deployment folder:

```sh
sh start.sh
```

The script validates the transfer and existing `.env`, imports `images.tar`, and runs Compose with local images only. It recreates the containers so the latest images and runtime settings are used; it does not delete persistent storage or overwrite `.env`. Docker's fixed `latest` name is used for both apps: **there is no tag/version argument to provide**. The bundle does not read/copy the build machine's env files; secrets enter the containers only from the target `.env` at runtime. Other API settings in that file (including receipt AI configuration) are reused too.

For a downloadable backup, install `zip` on the Pi once (`sudo apt install zip`), then run `sudo sh backup.sh`. It briefly stops the deployment, archives all of `data/` to `./backup/CoinageData-YYYY-MM-DD.zip`, and restarts only the services that were running, even on failure. Existing same-day backups are not overwritten. This is a physical PostgreSQL backup, not a portable SQL export; see [backup and restore caveats](docker/pi-README.md#downloadable-data-backup).

Compose cannot load archives itself. If you prefer to run Compose directly, first run `docker load --input images.tar`, then `docker compose up -d --no-build --pull never --force-recreate`. The shipped `compose.yaml` is discovered automatically, reads `.env`, and never attempts to build or pull images. `start.sh` also checks `SHA256SUMS` before importing.

The target `.env` must contain `COINAGE_POSTGRES_PASSWORD`, `COINAGE_API_JWT_SECRET`, `COINAGE_ADMIN_USERNAME`, and `COINAGE_ADMIN_PASSWORD`; optional database/user, project-name, and web-port settings are reused. PostgreSQL lives at `data/pg/` and uploads at `data/uploads/`, matching every other Compose stack. **Older installations must migrate first**; `start.sh` refuses known legacy directories rather than silently starting an empty database. Follow the [one-time storage migration](docker/pi-README.md#one-time-storage-migration), also included in the bundle's `README.md`. Intentional edits to bundled files require refreshing their checksums after verifying the original transfer; see that README. Edits to `.env` do not require new checksums. Back up data before updates; API startup applies migrations. Copy any uploads trapped in an older API container out before replacing it.

Prerequisites on the PC: Docker with Buildx and ARM64 build support, and Docker 28+ for platform-specific image export. The Pi needs a 64-bit OS, Docker with Compose, and `sha256sum`—no Node.js or Yarn. `yarn build:pi --dry-run` runs the app builds but only prints the Docker/export plan. The bundle command overwrites only its own generated files and refuses an output folder containing unexpected files such as `.env` or user data.

Use a strong database password, a random JWT secret (for example, `openssl rand -hex 32`), and a unique initial admin password in the Pi's `.env`. Restrict it to its owner with `chmod 600 .env`. Add HTTPS at a reverse proxy before exposing the app publicly, and restrict access to the published PostgreSQL port.

## Development server

```bash
corepack yarn dev:api # Starts the API server
corepack yarn dev:webapp # Starts the web application
```

### Automatic development login

To sign in automatically and skip the login screen, set `COINAGE_FORCED_LOGIN` in the root `.env` to an existing user's username, then restart the API:

```dotenv
COINAGE_FORCED_LOGIN="your-development-username"
```

The development webapp signs in before initial navigation, including when opening a protected page directly, and replaces any previously saved session with the configured user's session. A missing or empty username disables automatic login; a nonexistent user or an unavailable API leaves the normal login flow available. This does not create users or reset passwords.

This is development-only impersonation: no password is required or checked. Normal login still requires a valid password. Configuration is read by the API, not embedded in browser builds. Production builds replace the development-only registrations with empty ones: the API controller and webapp initializer are not bundled, and `/api/auth/forced-login` does not exist (returns `404`). Runtime guards remain as an additional safeguard for development builds. **Do not expose a development API with forced login enabled to untrusted networks:** anyone who can reach it can obtain the configured user's session.

Run `yarn nx run coinage-tools:verify-production-auth` to build both applications in production mode and check their output, including emitted source maps, for development authentication code, route names, and environment-variable markers.

## Database migrations

Local development does **not** apply migrations automatically. With PostgreSQL ready and `.env` configured, run `yarn migration:run` before the first start and whenever new migrations are added.

Production API builds (including Docker and Raspberry Pi bundles) apply pending migrations automatically at API startup, not while building. All pending migrations run in a single PostgreSQL transaction: if any migration fails, the entire pending batch is rolled back and API startup fails. Previously committed migrations are not undone, and replacing images does not roll them back.

### Creating a migration for SQL

```bash
yarn migration:create <migration_name>
```

## Database backups

With Docker and PostgreSQL running, create a compressed, portable PostgreSQL custom-format archive:

```bash
yarn db:dump
```

The command detects the running `coinage-db` container for this checkout, reads `COINAGE_POSTGRES_USER`, `COINAGE_POSTGRES_DB`, and `COINAGE_POSTGRES_PASSWORD` from the environment or `.env` (falling back to the container configuration), and writes `backups/<database>-<timestamp>.dump`. It works on Windows and Linux without a host PostgreSQL installation or binary shell redirection. Backups are Git-ignored, existing files are never overwritten, and failed dumps are removed.

Optional output and container selection:

```bash
yarn db:dump --output backups/pi-move.dump
yarn db:dump --container coinage-app-coinage-db-1
yarn db:dump --help
```

The archive includes schema, data, sequences, and migration history, but not PostgreSQL roles or receipt uploads. Copy uploads separately (`uploads/` for native development; `data/uploads/` for every Docker stack). For a final transfer, stop the source API before dumping and copying uploads. Restore into an empty PostgreSQL 18 database before starting the destination API; the dump is portable between PC and Raspberry Pi ARM64.

### Restoring on the same or another device

Copy the dump to the destination checkout's `backups/` directory. Start PostgreSQL 18, but keep the destination API stopped (Ctrl+C for native development, or stop the `coinage-api` service for the Docker stack). The destination database and PostgreSQL user must already exist; a fresh database is recommended.

Find the destination container with `docker ps --format "{{.Names}}"`. In these examples, replace the container name, `coinage-db-admin`, and `coinage-db` with the destination's container, `COINAGE_POSTGRES_USER`, and `COINAGE_POSTGRES_DB` values:

```bash
docker cp backups/pi-move.dump coinage-app-coinage-db-1:/tmp/coinage-restore.dump
docker exec coinage-app-coinage-db-1 pg_restore --username=coinage-db-admin --dbname=coinage-db --no-owner --no-privileges --single-transaction --exit-on-error /tmp/coinage-restore.dump
docker exec coinage-app-coinage-db-1 rm /tmp/coinage-restore.dump
```

The restore uses the destination user rather than requiring source PostgreSQL roles. Only remove the temporary copy after `pg_restore` succeeds. To restore over an existing database, back it up first and add `--clean --if-exists` to `pg_restore`: **this drops and replaces objects covered by the dump**. Unrelated objects can remain, so use an empty database for a clean migration.

Copy receipt uploads separately, configure the API with the destination database credentials, and restart it. Application accounts and their password hashes are included in the dump.

## Formatting the codebase

```bash
yarn format
```
