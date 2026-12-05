# Coinage — Centralized Job Management and Cancellation

**Status:** Proposed implementation requirements  
**Scope:** All managed background jobs; initial migration of receipt AI processing  
**Companion:** `coinage-chatgpt-integration-requirements.md`  
**Reviewed:** 2026-12-05; selected files on the repository default branch (master).  

## 1. Objective

Provide a single persistent control plane for background jobs in Coinage. Users must be able to inspect running, queued and historical jobs, cancel an individual job or all active jobs, prevent new execution, configure time limits and retry explicitly. Cancellation must stop actual work where supported, not merely hide a spinner. The primary motivation is avoiding unnecessary ChatGPT subscription usage and local model compute.

This requirement is independent of the ChatGPT OAuth method. The job manager must work with existing Ollama and LM Studio providers and the proposed ChatGPT subscription provider. No separately billed OpenAI API fallback is permitted by default.

**MVP decision:** use the existing NestJS API process, PostgreSQL/TypeORM, Angular and Socket.IO; do not introduce Redis, BullMQ, RabbitMQ, a new Docker service or a generic distributed workflow engine. Use a typed handler registry, a database-backed queue, and a small worker. Design for future background job types without migrating every scheduled maintenance task in this change. Inventory existing scheduled tasks and register user-relevant long-running work progressively; do not silently claim coverage for unmanaged tasks.

## 2. Repository findings

Reviewed repository: [Xtry333/Coinage](https://github.com/Xtry333/Coinage).

Paths below are relative to the repository root; the backend base is `packages/coinage-api/src/app/`.

| Current file | Observed behavior / change needed |
|---|---|
| `receipt-processing/services/ollama.service.ts` | Supports `ollama` and `lmstudio` behind one class; creates private AbortControllers; Ollama uses a wall-clock timeout, LM Studio SSE uses an inactivity timer; entity matching swallows failures into null. Introduce externally supplied cancellation and typed failures. |
| `receipt-processing/receipt-processing.scheduler.ts` | Checks PENDING and EXTRACTED receipts every 30 seconds; `isRunning` only protects scheduler cycles; startup resets PROCESSING indiscriminately. Some awaits precede its try/finally. Replace with persistent claims and recovery. |
| `receipt-processing/events/handlers/receipt-queued.handler.ts` | Checks availability and immediately dispatches processing independently of cron. Both paths can race. Make enqueue/wakeup the only responsibility. |
| `receipt-processing/commands/handlers/process-pending-receipt.handler.ts` | Extracts, writes EXTRACTED, invokes matching; errors usually return to PENDING. Cancellation must not become an ordinary retry. Separate extraction checkpoint from execution outcome. |
| `receipt-processing/commands/handlers/match-extracted-receipt.handler.ts` | Writes PROCESSED or leaves EXTRACTED for retry. Prevent stale writes after cancellation. |
| `receipt-processing/services/receipt-normalization.service.ts` | Uses `Promise.all` for matching items, fuzzy thresholds, and up to two AI attempts per ambiguous item/contractor (10 then 50 candidates). Unbounded fan-out can waste quota. Bound requests, propagate cancellation, retain checkpoints. |
| `daos/receipt.dao.ts` | `updateStatus` is unconditional by receipt ID; `resetStuckProcessing` resets every PROCESSING receipt. Use fenced state updates and lease recovery. |
| `controllers/receipts.controller.ts` | Upload/duplicate confirmation publish queue events; retry clears raw/extracted data. Enqueue transactionally; distinguish resume, retry and full reprocess. |
| `entities/Receipt.entity.ts`, `libs/interfaces/src/lib/ReceiptImageDTO.ts` | Existing receipt processing statuses lack explicit cancellation; align DTO mapping and domain status projection. |
| `events/events.gateway.ts` | Broadcasts receipt events globally; socket login trusts a supplied user ID. Secure subscriptions and avoid leaking job details; ensure one shared gateway instance. |
| `packages/coinage-webapp/src/app/receipt-details/receipt-details.component.ts` | Existing event-driven status and status endpoint; add job state/actions and reconnect reconciliation. |
| `libs/interfaces/src/lib/ReceiptAiReviewDTO.ts` | Keep current raw and normalized payload shape and manual review/confirmation flow. |
| `docker-compose.yml`, `README.md`, `package.json` | PostgreSQL, NestJS schedule/CQRS, Socket.IO and Nx already available; reuse native development and ARM64 Pi packaging. |

A receipt with N ambiguous items may currently cause up to 1 + 2 + 2N inference requests (extraction, contractor, item resolution), excluding retries and availability checks. For N=30 that is 63. This is a theoretical upper bound, not observed production usage.

## 3. Architecture

```mermaid
flowchart TD
  UI[Angular Jobs page and receipt actions] --> API[Authenticated Jobs API]
  Domain[Receipt upload and future modules] --> JM[Job Management Service]
  API --> JM
  JM --> DB[(PostgreSQL jobs and attempts)]
  DB --> Worker[Job Executor]
  Worker --> Registry[Typed job handlers]
  Registry --> Receipt[Receipt extraction and normalization]
  Receipt --> Provider[AI Provider abstraction]
  Provider --> Local[Ollama / LM Studio]
  Provider --> ChatGPT[ChatGPT subscription]
  JM --> WS[Authorized job events]
  WS --> UI
  API --> Cancel[Cancellation registry]
  Cancel --> Worker
```

Suggested backend folder `job-management/` with module, service, repository, executor, handler registry, controller and DTOs. Shared public DTOs in `libs/interfaces`; frontend Jobs page, data service and small global activity indicator. Names are suggestions, not existing paths. Keep job orchestration independent of receipt-specific DTOs and AI provider internals; domain modules register their handlers through dependency injection. Avoid circular imports with CQRS and duplicate gateway registration. Do not execute arbitrary user-supplied code, SQL, shell commands or handler names.

## 4. Persistent model and state machine

Recommended tables (TypeORM migration; names follow repository conventions):

### `job`

- UUID `id`, allow-listed `type` (initially `RECEIPT_PROCESSING`), scope/owner and `requestedByUserId`, target type and ID, target revision/image hash when relevant.
- `status`: QUEUED, RUNNING, CANCELLING, CANCELLED, SUCCEEDED, FAILED, TIMED_OUT, WAITING_RETRY, BLOCKED, INTERRUPTED. Terminal statuses: CANCELLED, SUCCEEDED, FAILED, TIMED_OUT, INTERRUPTED. BLOCKED/WAITING_RETRY must be explicitly distinguishable from RUNNING.
- `stage`, `completedUnits`, `totalUnits` (nullable), safe status message, priority (optional FIFO default), created/updated timestamps, start/finish times, `nextRunAt`, absolute deadline and last heartbeat.
- `provider`, model, connection/profile reference (not credentials); immutable execution configuration snapshot, schema version, attempt count and maximum attempts.
- Cancellation timestamp, actor and reason; block/failure code, sanitized explanation; current attempt ID and monotonic state version/fencing token.
- Persistent deduplication key (e.g. receipt ID plus operation/revision); partial unique index for active logical jobs. Retention and deletion policy for terminal metadata; do not delete receipts when removing history.

### `job_attempt`

- UUID, job ID, attempt number, worker ID, lease expiry, heartbeat, start/finish, outcome and safe error code; call counts, reported usage and completeness flag; optional per-call summary (no prompt/receipt contents).
- Distinguish cancellation request, local cancellation completion, and remote termination evidence. `remoteStopStatus`: NOT_STARTED, CONFIRMED, UNCONFIRMED, NOT_APPLICABLE as appropriate. Never treat a disconnected stream as confirmed remote termination.
- Manual retry creates a new logical execution (new job linked via `retryOfJobId`) and a new attempt; automatic retries add an attempt to the same job. Preserve history and never reactivate a terminal cancelled job.

### Queue control

Persist queue paused state and per-provider pause/block state, scope, actor and timestamp. Pause prevents new claims, not existing jobs. Resume does not resurrect cancelled or timed-out jobs. Stop all must support an atomic **pause and cancel all** operation; prevent a concurrent claim from escaping the stop operation using transactional synchronization between claim and control. Default to keeping the queue paused after an emergency stop until explicitly resumed. Scope must be clearly displayed and authorized.

### Transitions

```mermaid
stateDiagram-v2
  [*] --> QUEUED
  QUEUED --> RUNNING: atomic claim
  QUEUED --> CANCELLED: cancel
  QUEUED --> BLOCKED: provider unavailable
  BLOCKED --> QUEUED: explicit recovery or approved policy
  BLOCKED --> CANCELLED
  RUNNING --> CANCELLING: cancel requested
  CANCELLING --> CANCELLED: local execution stopped or fenced
  RUNNING --> SUCCEEDED: fenced commit
  RUNNING --> FAILED: permanent failure
  RUNNING --> TIMED_OUT: deadline reached
  RUNNING --> WAITING_RETRY: eligible transient failure
  WAITING_RETRY --> QUEUED: due and allowed
  WAITING_RETRY --> CANCELLED
  RUNNING --> INTERRUPTED: expired lease / uncertain execution
```

Cancellation of queued/blocked/retry-waiting work is immediate without contacting a provider. CANCELLING is a real transitional state; report when cancellation becomes terminal. If cancellation and success race, whichever guarded DB transition commits first wins; a late result cannot override cancellation, and a successful commit cannot be undone by cancel. Timeouts use the same cancellation machinery but are recorded as TIMED_OUT, not CANCELLED. Do not label terminal remote compute as confirmed when it is unknown.

## 5. Executor, concurrency and correctness

- Use a single logical queue dispatcher and bounded worker pool. Upload enqueues in a transaction with the receipt state change; event publication after commit wakes executor. A periodic DB poll is a recovery mechanism, not a second independent execution path. Initial polling suggestion: 2–5 seconds, event wakeups for immediate jobs.
- Claim eligible jobs in short DB transactions using PostgreSQL row locks / `FOR UPDATE SKIP LOCKED` and guard conditions. Commit claim before external I/O. Use a lease and monotonically unique attempt/fencing token. No transaction spans model inference. For MVP explicitly support one API worker process; if later scaled, enforce global concurrency and per-provider limits across workers in DB.
- All job and receipt output writes must be guarded by active job ID, attempt ID, expected state, current receipt revision and cancellation/deadline state, in the same transaction. Use row locks or conditional updates and check affected rows. Lock ordering must be consistent. Store extraction checkpoint atomically with stage progression. Publish events after commit.
- Prevent duplicate enqueue from upload, duplicate confirmation, retry, scheduler ticks and repeated HTTP requests. Deduplicate using active key and DB constraints, return existing job when appropriate. On new image upload or receipt deletion, require cancellation/fencing of existing job before replacing input or deleting. Never allow stale output to affect confirmed transfers.
- Maintain a runtime `Map<jobId, {attemptId, controller}>`. Register after claim, re-read persisted cancellation immediately before first operation; cancellation between claim and registration must still be observed. Remove entries in finally only for same attempt. Abort active work on persisted cancel, timeout, shutdown; DB remains the authority, not the map.
- Heartbeats renew leases. Suggested starting heartbeat 5s, lease 30s; tune and make configurable. On startup, recover only expired leases; CANCELLING with lost worker becomes CANCELLED with remote status UNCONFIRMED; abandoned RUNNING becomes INTERRUPTED by default for ChatGPT because prior remote usage is uncertain. Local safe recovery may be explicitly enabled. Never reset every PROCESSING receipt to PENDING.
- During shutdown, stop claims, abort active work, wait bounded grace period, persist interruption or cancellation as appropriate; recovery handles hard crashes. Do not auto-restart paid/quota-consuming operations after uncertain remote execution.
- For a provider that ignores abort, fence result writes and prohibit further calls immediately. After bounded cleanup grace, release local resources and record remote state unknown; if provider remains unhealthy, pause that provider rather than starting a stream of more potentially overlapping work. Do not kill the entire API or shared model server. Only terminate child processes that Coinage specifically owns for that job, if future handlers use them.

## 6. Cooperative cancellation contract

```ts
export interface JobExecutionContext {
    readonly jobId: string;
    readonly attemptId: string;
    readonly signal: AbortSignal;
    readonly deadlineAt: Date;
    reportProgress(progress: JobProgress): Promise<void>;
    assertActive(): Promise<void>; // check signal and authoritative fencing state
}

export interface ReceiptAiProvider {
    isAvailable(signal: AbortSignal): Promise<boolean>;
    extractReceiptData(imagePath: string, context: JobExecutionContext): Promise<ReceiptExtractionResult>;
    resolveEntityMatch(query: string, candidates: EntityCandidate[], context: JobExecutionContext,
        categories?: Category[]): Promise<EntityMatchResult | null>;
}
```

Illustrative interfaces; adapt to existing DTOs and provider integration. `assertActive` is for stage and side-effect boundaries, not every SSE chunk. Use `signal.throwIfAborted()` for cheap inner-loop checks. Compose job, per-request timeout and provider inactivity signals (Node supports AbortSignal.any); retain a reason so user cancellation is distinguishable from deadline, idle timeout, shutdown and network errors. Use the resulting signal for fetch, SDK calls, response consumption and cancellable waits. Close/release stream readers, cancel timers/listeners and settle child tasks in finally. Use async file I/O where useful and check before/after non-cancellable work. For synchronous CPU-heavy operations, yield or use an isolated worker if ever necessary; a signal cannot preempt arbitrary synchronous JS.

**Critical:** existing `resolveEntityMatch()` must stop swallowing cancellation into null. Null means valid no-match only. Throw typed cancellation, rate/quota, auth, invalid response and transient transport failures. No retry/fallback after cancellation. Reject partial streamed JSON as final extraction; do not treat a closed stream as success. Check abort state after I/O and before every commit. A provider adapter must not own an unobservable controller without composing the job signal.

## 7. AI request limits and provider-specific cancellation

| Provider | Required behavior |
|---|---|
| Ollama | Pass signal into `/api/generate`; abort pending fetch/stream. Prefer stream if useful for telemetry; integration-test server-side compute stop with installed version. Do not unload or kill a shared model server. |
| LM Studio | Abort the existing `/v1/chat/completions` fetch and SSE reader. Verify actual server-side stop. If disconnect is inadequate, evaluate the official LM Studio SDK cancellation interface as an optional adapter change; don't claim it applies automatically to existing REST transport. |
| ChatGPT subscription | Use official OAuth bearer flow and streaming Responses endpoint with `store:false`, `stream:true`. Pass cancellation signal to fetch/SDK and close stream. Do not use unsupported `background`, `max_output_tokens`, `max_tool_calls` or private ChatGPT endpoints. Successful output requires `response.completed`. Standard API cancel endpoint is only for background responses, so it is not a solution for this subscription flow. |

Cancellation guarantees no further Coinage calls or domain writes after a winning cancellation transition, and best-effort interruption of current remote inference. It cannot guarantee zero further provider-side usage or refund tokens already consumed. Show `Remote stop unconfirmed` when appropriate. No automatic resend after an ambiguous interrupted ChatGPT request. Disable SDK automatic retries; centralize retry policy. Verify actual behavior in a live, opt-in low-volume provider test; mocks alone cannot prove remote compute termination.

### Quota and cost safeguards

- Default ChatGPT concurrency: one in-flight inference per connection/profile, including child matching calls, and one receipt job at a time initially. Local provider concurrency default one, configurable independently. Every request (including retries) goes through a shared bounded semaphore and cancellation-aware admission check; acquire/release safely. Queue provider health checks separately; do not send inference as a health check.
- Replace unrestricted `Promise.all` item resolution with a bounded worker loop or sequential execution. Stop dispatching immediately after cancellation. Deduplicate identical queries within a receipt and reuse valid local matches. Keep fuzzy confidence and packaging rules unchanged; do not silently accept weaker matches.
- Consider batching ambiguous matches in a single text request as a second phase, with per-query allow-listed IDs, validation, explicit nulls, bounded batch size and fallback subject to budgets. Prefer simple serial matching initially. Never transmit the entire database for convenience.
- Recommended configurable defaults (proposals, not provider limits): job deadline 10 minutes from start; extraction request hard timeout 120s for ChatGPT, 600s for local; matching 30s ChatGPT / 120s local; stream inactivity 45s ChatGPT / 120s local. Local job deadline can be longer than individual stage timeouts. Enforce both hard and idle deadlines; streaming deltas must not extend hard deadline. Queue waiting does not count towards execution deadline; optionally set maximum queue age. Record elapsed time in UI.
- Suggested request budget per ChatGPT receipt: 20 inference attempts, configurable per job/provider; increment before dispatch atomically. When exhausted, stop AI requests, mark BLOCKED with `REQUEST_BUDGET_EXHAUSTED` and preserve progress; offer continue explicitly with revised budget or manual review. Include first call, matching retries and ambiguous requests; no automatic increase. Use optional lower reasoning effort only if officially supported by selected model/route; never send unsupported fields. Short prompts, bounded candidate sets and concise output shape help limit consumption.
- Capture reported input/output/reasoning/total tokens when present, model and provider; treat missing usage as unknown (especially cancelled streams), not zero. Separate actual reported tokens from any clearly labeled estimates. Request counts and limits are Coinage controls, not exact remaining ChatGPT subscription quotas. Do not invent remaining allowance/reset times or equate token counts with subscription consumption.
- On subscription quota failure (including SSE `response.failed`), block the affected connection and queued jobs until appropriate explicit recovery or reliably reported reset; respect Retry-After when supplied. No rapid polling of inference, no silent cloud fallback. For revoked OAuth/auth, block and prompt reconnect; token refresh must respect cancellation and be single-flight; do not repeatedly sign in or retry.
- Transient failures: only retry when policy classifies them as safe, with capped exponential backoff+jitter and attempt limits. Suggested default local max 3 total attempts; ChatGPT default 1 attempt for ambiguous dispatch, explicit retry from UI. Provider/model not found, invalid images, invalid schema, forbidden actions and configuration errors must be visible and not retried blindly. Stop on timeout; offer manual retry. A BLOCKED or retry-waiting job occupies no worker slot.

## 8. Receipt workflow migration

Keep receipt domain and job execution states separate. A receipt can contain successfully extracted data even if its matching job was cancelled. Use an explicit current job reference (or indexed lookup) and expose job status, domain checkpoint and user-facing status via DTO; add a CANCELLED/PAUSED-style projection only if needed for existing screens, and update enum mappings across backend/frontend. Do not make a single receipt status the queue source of truth.

1. Upload image, hash/duplicate detection and authorized receipt lookup as today. For non-duplicate processing, atomically persist receipt and queue job (including target revision and requested user/scope). Duplicate confirmation is another enqueue action through same service.
2. Job handler executes extraction, validates result, and persists existing `{raw: ...}` and raw response as appropriate. Checkpoint EXTRACTED, stage `MATCHING`. Do not dispatch a second untracked CQRS execution.
3. Normalize contractor/items with local fuzzy matching first and bounded AI calls. Progress counts reflect completed item resolutions, not estimated model percentage. Persist stage checkpoints; for MVP extraction checkpoint is required, granular per-item matching checkpoint optional but valuable. Use stable row index/identity for item checkpoints, revision/version validation and immutable extraction input. If resuming partial item matches, revalidate referenced entities and packaging against current catalog; invalidate stale checkpoints rather than trusting old IDs.
4. Commit `{raw, normalized}` and domain PROCESSED atomically with job SUCCEEDED, subject to fencing. Reuse existing review/confirmation UI; AI never creates financial transfers automatically. Incomplete results must not masquerade as confirmed extraction or normalization.
5. Cancel during extraction: preserve image; discard incomplete output. Cancel during matching: retain valid extraction and any committed checkpoints; no automatic requeue. Retry/resume skips extraction when checkpoint valid. Full reprocess explicitly discards/invalidates old AI data only after user confirmation; do not alter previously confirmed financial records.
6. Existing `POST /api/receipts/:id/retry` should delegate to job service, default resume from last valid stage; provide explicit full reprocess. Existing `pending` and `status` endpoints should reflect current jobs for compatibility; retire old scheduler-driven queue. Handle job/receipt migrations in same release.
7. Upgrade migration: map legacy PENDING to a queued job only if explicit prior intent/provider policy allows it; EXTRACTED with valid raw data maps to matching checkpoint; PROCESSING becomes interrupted (no silent replay). PROCESSED/NONE/DUPLICATE remain unchanged, legacy ERROR available for explicit retry. Backfill with idempotent constraints, preserve images/data. Start migrated cloud jobs paused/blocked until authorized configuration is known; never silently send historical receipts to cloud.

## 9. REST and real-time contracts

Routes are proposed under existing `/api` prefix:

| Method | Route | Behavior |
|---|---|---|
| GET | `/jobs?status=&type=&provider=&cursor=` | Authorized paginated history, newest first; active queue summary |
| GET | `/jobs/:id` | Job details, stage, attempts, safe error/usage |
| POST | `/jobs/:id/cancel` | Idempotent cancellation; returns current persisted state (202 while stopping, 200 terminal; conflict if already successfully committed) |
| POST | `/jobs/:id/retry` | New linked job for eligible terminal state; default resume, explicit full restart option, idempotency key |
| POST | `/jobs/cancel-all` | Cancel authorized active jobs in selected scope; optional `pauseQueue`, true by default for emergency stop |
| GET | `/jobs/queue` | Paused/blocked state and concurrency settings |
| POST | `/jobs/queue/pause` | Stop new claims; does not abort active jobs |
| POST | `/jobs/queue/resume` | Resume eligible jobs, no cancelled job resurrection |

Declare static paths safely relative to parameterized routes. Request payloads validated with class-validator. Return safe DTOs, not entities or secrets. No generic arbitrary job creation endpoint for MVP; domain actions enqueue through service. Consider explicit `POST /jobs/:id/continue` for blocked budget/quota jobs with authorized updated policy. Use correct HTTP status for auth, invalid transition and not found; avoid exposing other users' resource existence.

Socket.IO event `jobUpdated` carries authorized metadata: job ID, status, stage, version, progress, safe usage summary; `queueUpdated` carries relevant scope state. Throttle nonterminal progress events (e.g. ≤2/s per job), send terminal transitions promptly. Authenticate socket JWT using existing security model, derive identity from verified credential, authorize scope membership and room subscriptions on server; do not trust supplied user ID or use unrestricted broadcast. Update existing receipt events to avoid raw data broadcasts, or replace with authorized invalidation and REST refetch. Clear disconnected client state. HTTP state is authoritative; on reconnect or version gaps refetch, ignore old versions. If secure socket implementation is not ready, use authenticated polling instead, never unsafe broadcast.

## 10. Angular UX

- Jobs navigation page + header active count; group Running/Cancelling, Queued/Blocked/Retry waiting, History. Filter provider, type, status, date; sort and paginate. Show receipt link, provider/model, job stage, progress where measurable, queue wait vs runtime, attempts, last update, reported tokens/call counts, errors and remote cancellation evidence. Use indeterminate progress for extraction; matching can display `12/24`.
- Job details include attempt history, safe failure reason, remaining local request budget and retry eligibility. Avoid fake ETA or unknown subscription limit. Render `unknown` for missing tokens; do not expose credentials or raw prompts by default.
- Cancel button for running and queued jobs, available from Jobs page and receipt detail. Single cancel immediate or lightweight confirmation depending on destructive scope; no need to confirm cancelling a normal inference unless work is irreversible. Cancel all confirmation must show scope/count and clarify pause behavior. Show `Cancelling…` until server terminal state, handle races with success; button must remain idempotent and disabled after accepted transition.
- Pause queue vs cancel all are distinct. Resume queue explicit. User can retry cancelled/timed-out/failed/interrupted jobs, resume at checkpoint, or deliberately reprocess. Show blocked recovery action (reconnect provider, increase budget, switch local provider with explicit consent, manual review). Avoid accidental paid API calls. Do not cancel backend jobs just because browser closes or routes change.
- Keep existing receipt review/confirmation workflow. On cancellation, retain image and extraction checkpoint; allow user to correct/enter data manually. Prevent confirmation of stale AI results after image revision change. Use existing component conventions, localization, accessible labels, keyboard navigation, focus restoration and live status announcements. Avoid color-only status.

## 11. Security, persistence and configuration

- Use existing AuthGuard and verified requesting user; enforce job and target-resource authorization in service as well as controller. Existing receipt entity does not expose a clear owner field in the reviewed code; inspect actual shared-resource/account permissions before implementing scope. If global receipt resources are intentional, model authorized shared scope explicitly. Do not assume user ID supplied by client or blindly attach user scope without a migration. Admin-only global cancel/pause; ordinary users act on authorized jobs and connection usage only. Ensure selected ChatGPT OAuth account has consented to job scope; other Coinage users must not consume its allowance without explicit authorized sharing.
- Reuse PostgreSQL and existing backup/migration infrastructure. No tokens, receipt images, full prompts, candidates or provider raw errors in job metadata/logs/events. Store only safe codes, identifiers and usage; existing raw receipt response remains subject to receipt access controls. Audit who queued, cancelled, retried and paused; sanitize logs. Protect provider secrets independently of job records.
- Config proposal: `JOBS_ENABLED`, `JOBS_POLL_INTERVAL_MS`, `JOBS_MAX_CONCURRENT`, `JOBS_HEARTBEAT_MS`, `JOBS_LEASE_MS`, `JOBS_HISTORY_RETENTION_DAYS` (suggest 90 days), provider-specific concurrency/deadline/request-budget settings. Document and validate numeric ranges and precedence; preserve legacy local timeout env compatibility during refactor. Start with small configuration surface; expose user-adjustable policies in settings later if necessary, with admin limits. Never expose OAuth secrets to frontend. Persist operator queue pause across restarts. Apply migrations automatically on existing production startup per repository conventions; update `.env.template`, README and Pi documentation, test native and ARM64 deployments without additional containers.

## 12. Implementation sequence

1. Add job/attempt persistence, authorized controller and queue control; unit/integration tests for atomic claims, transitions and authorization. Add noop/mock handler for testing; no publicly callable arbitrary job handler.
2. Implement cancellation registry, executor, deadlines, request admission and typed error classification. Add tests for cancellation races and provider stream cleanup before enabling any new cloud inference.
3. Adapt existing local providers and receipt CQRS handlers to managed jobs; replace both old execution entry points with one enqueue/claim flow. Preserve receipt DTOs and review, migrate legacy rows and verify checkpoint resume.
4. Add Jobs page, receipt controls, activity indicator and authorized socket events (or polling until secured). Add queue controls and history.
5. Integrate the ChatGPT subscription provider from companion requirements; verify allowed OAuth/inference behavior separately, enforce documented streaming constraints, quota blocking and no separately billed fallback. Live tests only with explicit opt-in and small inputs.
6. Optional improvements: per-item checkpoints, matching batches, priority scheduling, more job types and richer usage metrics. Reevaluate dedicated queue technology only if scale/distributed workers warrant it.

## 13. Acceptance criteria / regression tests

- Queued cancellation sends zero inference calls and is never restarted by poll or restart. Waiting retry / blocked cancellation also remains terminal.
- Running cancellation calls abort on the actual provider signal; no more matching requests begin after cancellation. Provider that ignores abort and returns late cannot overwrite job/receipt state. Cancel during claim/registration, stream read, matching retry, checkpoint commit and final commit; exactly one valid terminal outcome.
- Timeout produces TIMED_OUT and aborts active I/O even when SSE events continue; idle and hard timeout are independently tested. A user cancel remains CANCELLED rather than PENDING/ERROR/retry. No swallowed abort in matching logic.
- Upload event and scheduler wake concurrently; repeated retry or duplicate requests cannot create duplicate active jobs. Job claims are atomic using real PostgreSQL integration tests (not only mocked DAO). No stale attempt writes after lease loss or image replacement.
- Pause stops claims; cancel-all+pause handles concurrent enqueue/claim safely; all targeted in-flight jobs receive cancellation. Jobs added afterward remain queued while paused. Unauthorized user cannot cancel global jobs or read another scope's history/events.
- Restart with cancelled jobs preserves cancellation; expired active lease follows interruption policy, no silent duplicate ChatGPT calls; resume from valid EXTRACTED checkpoint skips extraction. Confirmed financial transfers unchanged.
- Large receipt never exceeds configured in-flight requests or request budget; no unbounded `Promise.all`; no new requests after quota/budget blocking. HTTP/SSE quota errors block correct profile. SDK retry disabled; no unexpected paid API requests.
- Missing or partial usage displayed as unknown, not zero; no guarantee claimed about unverified remote termination. Verify provider cancellation in controlled live tests for installed Ollama/LM Studio and eligible ChatGPT OAuth connection, documenting observed server behavior. If cloud eligibility unavailable, local implementation and mocks still pass and ChatGPT remains disabled.
- Existing receipt extraction, normalization, packaging selection, duplicate detection, manual review and confirmation regression tests pass. Frontend status reconciles after reconnect and terminal versions cannot regress. No raw job content/credentials leaked over sockets or logs.
- Run existing Nx API/webapp/tools tests, typecheck, lint, production builds, Docker compose validation and relevant Cypress tests. Verify Pi migration/restart retains queue state and uploads. No dependency or deployment changes outside scope unless justified.

## 14. Official references and constraints

Verified 2026-12-05:

- OpenAI [ChatGPT plan usage — models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference): official OAuth bearer endpoint, streaming and completion event handling.
- OpenAI [Preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations): streaming required; background and max output tokens unsupported in this flow.
- OpenAI [Cancel a response](https://developers.openai.com/api/reference/resources/responses/methods/cancel): background responses only; not applicable to subscription-streaming route as documented.
- OpenAI [Errors and recovery](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery): distinguish subscription eligibility, quota and authorization errors.
- LM Studio [Cancelling predictions (TypeScript SDK)](https://lmstudio.ai/docs/typescript/llm-prediction/cancelling-predictions): explicit cancel and AbortSignal support in SDK; REST cancellation must be tested separately.
- Ollama [Streaming](https://github.com/ollama/ollama/blob/main/docs/api/streaming.mdx) and [maintainer discussion on disconnect cancellation](https://github.com/ollama/ollama/issues/5270): validate installed server behavior.

## 15. Assumptions and outstanding verification

- Review was static, focused on selected repository files; no repository changes, migration execution, provider calls, load tests or live OAuth tests were made.
- Central manager covers all managed background jobs, receipt processing first. Future job handlers must register with it and honor its cancellation/side-effect contract. Synchronous interactive actions and housekeeping tasks are not automatically cancellable.
- PostgreSQL-backed single-worker design, suggested default budgets/timeouts, history retention and global/admin actions are proposed decisions, not user-specified values. Tune with actual receipt workloads. Exact job visibility/ownership requires checking repository's access model before implementation.
- Remote inference termination and subscription savings remain provider/version dependent. Coinage can guarantee fencing, no new dispatch and best-effort abort, not refunds or a hard remote token cap. ChatGPT subscription authorization/eligibility remains an independent feasibility gate.
