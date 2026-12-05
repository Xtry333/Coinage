import { ACTIVE_JOB_STATUSES, JobAttemptDTO, JobPageDTO, JobQueueDTO } from '@app/interfaces';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { DataSource, EntityManager } from 'typeorm';

import { User } from '../entities/User.entity';
import { workerCapacity } from './job-capacity';
import { JobRow, publicJob } from './job.types';

export type JobActor = Pick<User, 'id' | 'name'> & Partial<Pick<User, 'isSystemUser'>>;
export interface JobFilters {
    status?: string;
    provider?: string;
    type?: string;
    date?: string;
    cursor?: string;
    order?: 'newest' | 'oldest';
}

@Injectable()
export class JobStore {
    public readonly events = new EventEmitter();

    public constructor(public readonly db: DataSource) {}

    public isAdmin(user: JobActor): boolean {
        const configuredId = process.env['JOBS_ADMIN_USER_ID'];
        return configuredId ? String(user.id) === configuredId : !!user.isSystemUser && user.name === process.env['COINAGE_ADMIN_USERNAME']?.trim();
    }

    public checkAccess(job: JobRow | undefined, user: JobActor): asserts job is JobRow {
        if (!job || (!this.isAdmin(user) && job.requested_by !== user.id)) throw new NotFoundException('Job not found');
    }

    // Take the installation lock before touching any job or target. Keep provider I/O outside the transaction.
    public locked<T>(operation: (manager: EntityManager) => Promise<T>): Promise<T> {
        return this.db.transaction(async (manager) => {
            await manager.query(`SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='5s'`);
            const rows = await manager.query("SELECT scope FROM job_queue WHERE scope='installation' FOR UPDATE");
            if (!rows.length) throw new Error('Queue control missing');
            return operation(manager);
        });
    }

    public async find(id: string, manager = this.db.manager): Promise<JobRow | undefined> {
        return (await manager.query('SELECT * FROM job WHERE id=$1', [id]))[0];
    }

    public async details(id: string, user: JobActor) {
        const job = await this.find(id);
        this.checkAccess(job, user);
        const attempts: JobAttemptDTO[] = await this.db.query(
            `SELECT number,started_at AS "startedAt",finished_at AS "finishedAt",
            outcome,code,calls,reported_tokens AS "reportedTokens",input_tokens AS "inputTokens",output_tokens AS "outputTokens",reasoning_tokens AS "reasoningTokens",
            usage_complete AS "usageComplete",remote_stop_status AS "remoteStopStatus"
            FROM job_attempt WHERE job_id=$1 ORDER BY number`,
            [id],
        );
        return { ...publicJob(job), attempts };
    }

    public async list(user: JobActor, filters: JobFilters): Promise<JobPageDTO> {
        const cursor = filters.cursor ? await this.find(filters.cursor) : undefined;
        if (filters.cursor) this.checkAccess(cursor, user);
        const oldest = filters.order === 'oldest';
        const rows: JobRow[] = await this.db.query(
            `SELECT * FROM job WHERE ($1::int IS NULL OR requested_by=$1)
            AND ($2::text IS NULL OR status=$2) AND ($3::text IS NULL OR provider=$3) AND ($4::text IS NULL OR type=$4)
            AND ($5::timestamptz IS NULL OR (created_at >= $5 AND created_at < $5::timestamptz + interval '1 day'))
            AND ($6::timestamptz IS NULL OR (created_at,id)${oldest ? '>' : '<'}($6,$7::uuid))
            ORDER BY created_at ${oldest ? 'ASC' : 'DESC'},id ${oldest ? 'ASC' : 'DESC'} LIMIT 51`,
            [this.isAdmin(user) ? null : user.id, filters.status, filters.provider, filters.type, filters.date, cursor?.created_at, cursor?.id],
        );
        const jobs = rows.slice(0, 50).map(publicJob);
        return { jobs, nextCursor: rows.length > jobs.length ? jobs[jobs.length - 1].id : null };
    }

    public async queue(user: JobActor): Promise<JobQueueDTO> {
        const scopes: { scope: string; paused: boolean }[] = await this.db.query('SELECT scope,paused FROM job_queue');
        const canManage = this.isAdmin(user);
        const [summary] = await this.db.query('SELECT count(*)::int AS count FROM job WHERE status=ANY($1) AND ($2::int IS NULL OR requested_by=$2)', [
            ACTIVE_JOB_STATUSES,
            canManage ? null : user.id,
        ]);
        return {
            enabled: process.env['JOBS_ENABLED'] !== 'false',
            concurrency: workerCapacity(),
            paused: !!scopes.find((s) => s.scope === 'installation')?.paused,
            userPaused: !!scopes.find((s) => s.scope === `user:${user.id}`)?.paused,
            blockedProviders: scopes.filter((s) => ['ollama', 'lmstudio'].includes(s.scope) && s.paused).map((s) => s.scope),
            activeCount: summary.count,
            canManage,
        };
    }

    public async setPaused(user: JobActor, paused: boolean, provider?: string, mine = false) {
        if ((!mine || provider) && !this.isAdmin(user)) throw new ForbiddenException();
        if (provider && !['ollama', 'lmstudio'].includes(provider)) throw new BadRequestException('Unknown provider');
        await this.locked(async (manager) => {
            if (!paused && provider) {
                const cooldown = await manager.query('SELECT scope FROM job_queue WHERE scope=$1 AND resume_after>now()', [provider]);
                if (cooldown.length) throw new ConflictException('Provider retry interval has not elapsed');
            }
            await this.pauseScope(manager, provider ?? (mine ? `user:${user.id}` : 'installation'), paused, user.id);
            if (!paused && provider)
                await manager.query(
                    `UPDATE job SET status='QUEUED',code=NULL,version=version+1,updated_at=now()
                WHERE provider=$1 AND status='BLOCKED' AND code='PROVIDER_BLOCKED'`,
                    [provider],
                );
        });
        this.events.emit('wake');
        return this.queue(user);
    }

    public async pauseScope(manager: EntityManager, scope: string, paused: boolean, actor: number | null, code?: string, retryAfterMs = 0): Promise<void> {
        await manager.query(
            `INSERT INTO job_queue(scope,paused,actor,block_code,resume_after) VALUES($1,$2,$3,$4,
            CASE WHEN $5::float8>0 THEN now()+ $5 * interval '1 millisecond' END)
            ON CONFLICT(scope) DO UPDATE SET paused=excluded.paused,actor=excluded.actor,updated_at=now(),
            block_code=CASE WHEN excluded.paused THEN COALESCE(excluded.block_code,job_queue.block_code) END,
            resume_after=CASE WHEN excluded.paused THEN greatest(excluded.resume_after,job_queue.resume_after) END`,
            [scope, paused, actor, code, retryAfterMs],
        );
    }

    public async cancel(user: JobActor, id: string) {
        const row = await this.locked(async (manager) => {
            const job = await this.find(id, manager);
            this.checkAccess(job, user);
            if (job.status === 'SUCCEEDED') throw new ConflictException('Job already succeeded');
            await this.cancelRows(manager, user.id, [id], 'USER_REQUEST');
            return (await this.find(id, manager))!;
        });
        if (row.status === 'CANCELLING') this.events.emit('abort', id);
        return publicJob(row);
    }

    public async cancelAll(user: JobActor, pause: boolean, mine = false) {
        if (!mine && !this.isAdmin(user)) throw new ForbiddenException();
        const ids = await this.locked(async (manager) => {
            if (pause) await this.pauseScope(manager, mine ? `user:${user.id}` : 'installation', true, user.id);
            return this.cancelRows(manager, user.id, null, mine ? 'USER_STOP_ALL' : 'INSTALLATION_STOP', mine);
        });
        for (const id of ids) this.events.emit('abort', id);
        return this.queue(user);
    }

    private async cancelRows(manager: EntityManager, actor: number, ids: string[] | null, reason: string, mine = false): Promise<string[]> {
        const rows: { id: string }[] = await manager.query(
            `WITH changed AS (UPDATE job SET
            status=CASE WHEN status='RUNNING' THEN 'CANCELLING' ELSE 'CANCELLED' END,
            finished_at=CASE WHEN status='RUNNING' THEN NULL ELSE now() END, next_run_at=NULL,
            cancelled_by=$1,cancel_requested_at=now(),cancel_reason=$3,version=version+1,updated_at=now()
            WHERE ($2::uuid[] IS NULL OR id=ANY($2)) AND (NOT $4 OR requested_by=$1) AND status IN ('RUNNING','QUEUED','BLOCKED','WAITING_RETRY') RETURNING id,status)
            SELECT id FROM changed WHERE status='CANCELLING'`,
            [actor, ids, reason, mine],
        );
        return rows.map((row) => row.id);
    }
}
