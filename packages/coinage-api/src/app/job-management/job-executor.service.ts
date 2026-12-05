import { JobStatus, JobType } from '@app/interfaces';
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { EntityManager } from 'typeorm';

import { localCapacity, workerCapacity } from './job-capacity';
import { JobStore } from './job-store.service';
import { integerSetting, JobContext, JobFailure, JobHandler, JobRow } from './job.types';

@Injectable()
export class JobExecutor implements OnApplicationBootstrap, OnModuleDestroy {
    private readonly handlers = new Map<JobType, JobHandler>();
    private readonly active = new Map<string, { attempt: string; controller: AbortController }>();
    private readonly logger = new Logger(JobExecutor.name);
    private readonly worker = randomUUID();
    private readonly capacity = workerCapacity();
    private readonly providerLimit = localCapacity();
    private readonly tasks = new Set<Promise<void>>();
    private readonly heartbeatMs = integerSetting('JOBS_HEARTBEAT_MS', 5000, 100, 60000);
    private readonly leaseMs = integerSetting('JOBS_LEASE_MS', 30000, 2 * this.heartbeatMs, 600000);
    private readonly pollMs = integerSetting('JOBS_POLL_INTERVAL_MS', 3000, 100, 60000);
    private readonly retention = integerSetting('JOBS_HISTORY_RETENTION_DAYS', 90, 1, 3650);
    private timer?: ReturnType<typeof setInterval>;
    private cycle?: Promise<void>;
    private stopping = false;
    private nextPrune = 0;

    public constructor(private readonly store: JobStore) {}

    public register(type: JobType, handler: JobHandler): void {
        if (this.handlers.has(type)) throw new Error(`Duplicate handler for ${type}`);
        this.handlers.set(type, handler);
    }

    public onApplicationBootstrap() {
        this.store.events.on('wake', this.wake);
        this.store.events.on('abort', this.abort);
        this.timer = setInterval(this.wake, this.pollMs);
        this.wake();
    }

    private readonly abort = (id: string) => this.active.get(id)?.controller.abort(new JobFailure('CANCEL_REQUESTED'));
    private readonly wake = () => {
        if (this.cycle || this.stopping) return;
        this.cycle = this.dispatch()
            .catch(() => this.logger.error('Job dispatcher unavailable; will poll again'))
            .finally(() => {
                this.cycle = undefined;
            });
    };

    private async dispatch() {
        while (!this.stopping && this.tasks.size < this.capacity) {
            const job = await this.store.locked(async (m) => {
                const lost: JobRow[] = await m.query(`SELECT * FROM job WHERE status IN ('RUNNING','CANCELLING') AND lease_until <= now() FOR UPDATE`);
                for (const row of lost) await this.finish(m, row, row.status === 'CANCELLING' ? 'CANCELLED' : 'INTERRUPTED', 'LEASE_LOST');
                await m.query(`UPDATE job SET status='TIMED_OUT',code='DEADLINE',updated_at=now(),finished_at=now(),next_run_at=NULL,version=version+1
                    WHERE status='WAITING_RETRY' AND deadline_at<=now()`);
                if (Date.now() >= this.nextPrune) {
                    await m.query("DELETE FROM job WHERE finished_at < now() - $1 * interval '1 day'", [this.retention]);
                    this.nextPrune = Date.now() + 3600000;
                }
                if (process.env['JOBS_ENABLED'] === 'false' || this.stopping) return;
                const [row]: JobRow[] = await m.query(
                    `SELECT * FROM job j WHERE
                    (status='QUEUED' OR (status='WAITING_RETRY' AND next_run_at<=now()))
                    AND NOT EXISTS (SELECT 1 FROM job_queue WHERE paused AND scope IN ('installation',j.provider,'user:' || j.requested_by))
                    AND (SELECT count(*) FROM job WHERE status IN ('RUNNING','CANCELLING')) < $1
                    AND (SELECT count(*) FROM job p WHERE p.provider=j.provider AND p.status IN ('RUNNING','CANCELLING')) < $2
                    ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`,
                    [this.capacity, this.providerLimit],
                );
                if (!row) return;
                const attempt = randomUUID();
                await m.query(
                    `UPDATE job SET status='RUNNING',attempt_id=$2,attempt_count=attempt_count+1,started_at=COALESCE(started_at,now()),
                    lease_until=now()+$3 * interval '1 millisecond',deadline_at=COALESCE(deadline_at,now()+$4 * interval '1 millisecond'),
                    heartbeat_at=now(),updated_at=now(),version=version+1,code=NULL,next_run_at=NULL WHERE id=$1`,
                    [row.id, attempt, this.leaseMs, row.config.deadlineMs],
                );
                await m.query(
                    `INSERT INTO job_attempt(id,job_id,number,worker_id,heartbeat_at,lease_until)
                    SELECT attempt_id,id,attempt_count,$2,heartbeat_at,lease_until FROM job WHERE id=$1`,
                    [row.id, this.worker],
                );
                return this.store.find(row.id, m);
            });
            if (!job) return;
            const task = this.run(job)
                .catch(() => this.logger.error('Could not finalize job attempt; lease recovery will reconcile it'))
                .finally(() => {
                    this.tasks.delete(task);
                    this.wake();
                });
            this.tasks.add(task);
        }
    }

    private async run(job: JobRow) {
        const controller = new AbortController();
        const { signal } = controller;
        this.active.set(job.id, { attempt: job.attempt_id!, controller });
        const handler = this.handlers.get(job.type);
        const timeout = setTimeout(() => controller.abort(new JobFailure('DEADLINE', 'TIMED_OUT')), Math.max(0, job.deadline_at!.getTime() - Date.now()));
        const fence = <T>(operation: (m: EntityManager, row: JobRow) => Promise<T>) =>
            this.store.locked(async (m) => {
                signal.throwIfAborted();
                const row = await this.store.find(job.id, m);
                if (!row || row.status !== 'RUNNING' || row.attempt_id !== job.attempt_id || row.lease_until!.getTime() <= Date.now()) {
                    throw new JobFailure('FENCED', 'INTERRUPTED');
                }
                if (row.deadline_at!.getTime() <= Date.now()) throw new JobFailure('DEADLINE', 'TIMED_OUT');
                if (!handler) throw new JobFailure('HANDLER_UNAVAILABLE');
                await handler.validateTarget(m, row);
                const value = await operation(m, row);
                signal.throwIfAborted();
                if (row.deadline_at!.getTime() <= Date.now()) throw new JobFailure('DEADLINE', 'TIMED_OUT');
                if (row.lease_until!.getTime() <= Date.now()) throw new JobFailure('LEASE_LOST', 'INTERRUPTED');
                return value;
            });
        let heartbeating = false;
        const heartbeat = setInterval(() => {
            if (heartbeating) return;
            heartbeating = true;
            void fence(async (m) => {
                await m.query(`UPDATE job SET heartbeat_at=now(),lease_until=now()+$2 * interval '1 millisecond' WHERE id=$1`, [job.id, this.leaseMs]);
                await m.query(`UPDATE job_attempt SET heartbeat_at=now(),lease_until=now()+$2 * interval '1 millisecond' WHERE id=$1`, [
                    job.attempt_id,
                    this.leaseMs,
                ]);
            })
                .catch((err) => controller.abort(err))
                .finally(() => {
                    heartbeating = false;
                });
        }, this.heartbeatMs);
        const ctx: JobContext = {
            job,
            signal,
            deadlineAt: job.deadline_at!,
            assertActive: () => fence(async () => undefined),
            admit: () =>
                fence(async (m, row) => {
                    const blocked = await m.query('SELECT scope FROM job_queue WHERE scope=$1 AND paused AND block_code IS NOT NULL', [row.provider]);
                    if (blocked.length) throw new JobFailure('PROVIDER_BLOCKED', 'BLOCKED');
                    if (row.calls >= row.config.budget) throw new JobFailure('REQUEST_BUDGET_EXHAUSTED', 'BLOCKED');
                    await m.query('UPDATE job SET calls=calls+1,version=version+1,updated_at=now() WHERE id=$1', [job.id]);
                    await m.query("UPDATE job_attempt SET calls=calls+1,usage_complete=false,remote_stop_status='UNCONFIRMED' WHERE id=$1", [job.attempt_id]);
                }),
            usage: (tokens) =>
                fence(async (m) => {
                    await m.query(
                        `UPDATE job_attempt SET reported_tokens=CASE WHEN $2::int IS NULL THEN reported_tokens ELSE COALESCE(reported_tokens,0)+$2 END,
                    input_tokens=CASE WHEN $3::int IS NULL THEN input_tokens ELSE COALESCE(input_tokens,0)+$3 END,
                    output_tokens=CASE WHEN $4::int IS NULL THEN output_tokens ELSE COALESCE(output_tokens,0)+$4 END,
                    reasoning_tokens=CASE WHEN $5::int IS NULL THEN reasoning_tokens ELSE COALESCE(reasoning_tokens,0)+$5 END,
                    reports=reports+CASE WHEN $2 IS NULL THEN 0 ELSE 1 END,usage_complete=($2 IS NOT NULL AND calls=reports+1) WHERE id=$1`,
                        [job.attempt_id, tokens.total, tokens.input, tokens.output, tokens.reasoning],
                    );
                }),
            progress: (done, total) =>
                fence(async (m) => {
                    await m.query('UPDATE job SET completed_units=$2,total_units=$3,updated_at=now(),version=version+1 WHERE id=$1', [job.id, done, total]);
                }),
            checkpoint: (write, stage) =>
                fence(async (m) => {
                    const value = await write(m);
                    if (stage) await m.query('UPDATE job SET stage=$2,updated_at=now(),version=version+1 WHERE id=$1', [job.id, stage]);
                    return value;
                }),
        };
        let settled = true;
        let grace: ReturnType<typeof setTimeout> | undefined;
        const stop = new Promise<never>((_, reject) =>
            signal.addEventListener(
                'abort',
                () => {
                    grace = setTimeout(() => reject(signal.reason), 1500);
                },
                { once: true },
            ),
        );
        try {
            if (this.stopping) controller.abort(new JobFailure('SHUTDOWN', 'INTERRUPTED'));
            await ctx.assertActive();
            settled = false;
            const work = handler!.execute(ctx).finally(() => {
                settled = true;
            });
            const write = await Promise.race([work, stop]);
            await fence(async (m, row) => {
                await write(m);
                await this.finish(m, row, 'SUCCEEDED', null);
            });
        } catch (error) {
            const failure = signal.reason ?? error;
            const unsettled = signal.aborted && !settled;
            await this.store.locked(async (m) => {
                const row = await this.store.find(job.id, m);
                if (!row || row.attempt_id !== job.attempt_id || !['RUNNING', 'CANCELLING'].includes(row.status)) return;
                const reason = failure instanceof JobFailure ? failure : new JobFailure('EXECUTION_FAILED');
                if (unsettled || reason.blockProvider) {
                    await this.store.pauseScope(m, row.provider, true, null, unsettled ? 'ABORT_UNSETTLED' : reason.code, reason.retryAfterMs);
                    await m.query(
                        `UPDATE job SET status='BLOCKED',code='PROVIDER_BLOCKED',version=version+1,updated_at=now()
                        WHERE provider=$1 AND status IN ('QUEUED','WAITING_RETRY')`,
                        [row.provider],
                    );
                }
                let outcome: JobStatus = reason.outcome;
                if (row.status === 'CANCELLING') outcome = 'CANCELLED';
                else if (row.lease_until!.getTime() <= Date.now()) outcome = 'INTERRUPTED';
                else if (row.deadline_at!.getTime() <= Date.now()) outcome = 'TIMED_OUT';
                else if (outcome === 'WAITING_RETRY' && row.attempt_count >= row.config.maxAttempts) outcome = 'FAILED';
                const code =
                    outcome === 'CANCELLED' ? 'CANCEL_REQUESTED' : outcome === 'TIMED_OUT' && reason.outcome !== 'TIMED_OUT' ? 'DEADLINE' : reason.code;
                await this.finish(m, row, outcome, code, reason.retryAfterMs);
            });
        } finally {
            clearTimeout(timeout);
            clearTimeout(grace);
            clearInterval(heartbeat);
            if (this.active.get(job.id)?.attempt === job.attempt_id) this.active.delete(job.id);
        }
    }

    private async finish(m: EntityManager, row: JobRow, status: JobStatus, code: string | null, retryAfter = 0) {
        const delay = Math.max(retryAfter, Math.min(300000, 5000 * 2 ** (row.attempt_count - 1)) + Math.random() * 1000);
        await m.query(
            `UPDATE job_attempt SET outcome=$2,code=$3,finished_at=now(),
            remote_stop_status=CASE WHEN calls=0 THEN 'NOT_STARTED' WHEN $2='SUCCEEDED' THEN 'NOT_APPLICABLE' ELSE remote_stop_status END
            WHERE id=$1`,
            [row.attempt_id, status, code],
        );
        await m.query(
            `UPDATE job SET status=$2,code=$3,version=version+1,updated_at=now(),lease_until=NULL,
            finished_at=CASE WHEN $2 IN ('WAITING_RETRY','BLOCKED') THEN NULL ELSE now() END,
            next_run_at=CASE WHEN $2='WAITING_RETRY' THEN now()+$4 * interval '1 millisecond' END WHERE id=$1`,
            [row.id, status, code, delay],
        );
    }

    public async onModuleDestroy() {
        this.stopping = true;
        clearInterval(this.timer);
        this.store.events.off('abort', this.abort);
        this.store.events.off('wake', this.wake);
        for (const { controller } of this.active.values()) controller.abort(new JobFailure('SHUTDOWN', 'INTERRUPTED'));
        const stop = async () => {
            await this.cycle;
            await Promise.all(this.tasks);
        };
        let grace: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([
                stop(),
                new Promise<void>((resolve) => {
                    grace = setTimeout(resolve, 5000);
                }),
            ]);
        } finally {
            clearTimeout(grace);
        }
    }
}
