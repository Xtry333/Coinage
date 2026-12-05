import type { JobDTO, JobStatus, JobType } from '@app/interfaces';
import type { EntityManager } from 'typeorm';

export interface JobConfig {
    profileId?: string;
    schemaVersion: 1;
    deadlineMs: number;
    budget: number;
    maxAttempts: number;
}

// PostgreSQL returns timestamptz columns as Date and jsonb as parsed objects.
export interface JobRow {
    id: string;
    type: JobType;
    target_id: number;
    revision: string | null;
    requested_by: number | null;
    retry_of_job_id: string | null;
    provider: string;
    model: string;
    config: JobConfig;
    status: JobStatus;
    stage: string;
    completed_units: number;
    total_units: number | null;
    created_at: Date;
    updated_at: Date;
    started_at: Date | null;
    finished_at: Date | null;
    deadline_at: Date | null;
    next_run_at: Date | null;
    lease_until: Date | null;
    attempt_id: string | null;
    attempt_count: number;
    calls: number;
    version: number;
    code: string | null;
}

export function publicJob(row: JobRow): JobDTO {
    return {
        id: row.id,
        type: row.type,
        targetId: row.target_id,
        provider: row.provider,
        model: row.model,
        profileId: row.config.profileId,
        status: row.status,
        stage: row.stage,
        completedUnits: row.completed_units,
        totalUnits: row.total_units,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
        startedAt: row.started_at?.toISOString() ?? null,
        finishedAt: row.finished_at?.toISOString() ?? null,
        deadlineAt: row.deadline_at?.toISOString() ?? null,
        nextRunAt: row.next_run_at?.toISOString() ?? null,
        retryOfJobId: row.retry_of_job_id,
        attemptCount: row.attempt_count,
        maxAttempts: row.config.maxAttempts,
        budget: row.config.budget,
        calls: row.calls,
        version: row.version,
        code: row.code,
    };
}

export class JobFailure extends Error {
    constructor(
        public readonly code: string,
        public readonly outcome: 'FAILED' | 'WAITING_RETRY' | 'BLOCKED' | 'INTERRUPTED' | 'TIMED_OUT' = 'FAILED',
        public readonly blockProvider = false,
        public readonly retryAfterMs = 0,
    ) {
        super(code);
    }
}

export interface TokenUsage {
    total?: number;
    input?: number;
    output?: number;
    reasoning?: number;
}

export interface RequestAdmission {
    signal: AbortSignal;
    admit(): Promise<void>;
    usage(tokens: TokenUsage): Promise<void>;
    progress(done: number, total: number): Promise<void>;
}

export interface JobContext extends RequestAdmission {
    readonly job: JobRow;
    readonly deadlineAt: Date;
    assertActive(): Promise<void>;
    checkpoint<T>(write: (manager: EntityManager) => Promise<T>, stage?: string): Promise<T>;
}

// The returned output writer runs under the same fence/transaction as SUCCEEDED.
export interface JobHandler {
    execute(ctx: JobContext): Promise<(manager: EntityManager) => Promise<void>>;
    validateTarget(manager: EntityManager, job: JobRow): Promise<void>;
}

export function integerSetting(name: string, fallback: number, min: number, max: number): number {
    const raw = process.env[name];
    const value = raw ? Number(raw) : fallback;
    if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
    return value;
}
