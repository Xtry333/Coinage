export const ACTIVE_JOB_STATUSES = ['QUEUED', 'RUNNING', 'CANCELLING', 'WAITING_RETRY', 'BLOCKED'] as const;
export const JOB_STATUSES = [...ACTIVE_JOB_STATUSES, 'CANCELLED', 'SUCCEEDED', 'FAILED', 'TIMED_OUT', 'INTERRUPTED'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export type JobType = 'RECEIPT_PROCESSING';
export type RemoteStopStatus = 'NOT_STARTED' | 'UNCONFIRMED' | 'NOT_APPLICABLE' | 'CONFIRMED';

export interface JobDTO {
    id: string;
    type: JobType;
    targetId: number;
    provider: string;
    model: string;
    profileId?: string;
    status: JobStatus;
    stage: string;
    completedUnits: number;
    totalUnits: number | null;
    version: number;
    attemptCount: number;
    maxAttempts: number;
    calls: number;
    budget: number;
    code: string | null;
    retryOfJobId: string | null;
    createdAt: string;
    updatedAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    deadlineAt: string | null;
    nextRunAt: string | null;
}

export interface JobAttemptDTO {
    number: number;
    startedAt: string;
    finishedAt: string | null;
    outcome: JobStatus | null;
    code: string | null;
    calls: number;
    reportedTokens: number | null;
    inputTokens: number | null;
    outputTokens: number | null;
    reasoningTokens: number | null;
    usageComplete: boolean;
    remoteStopStatus: RemoteStopStatus;
}

export interface JobQueueDTO {
    paused: boolean;
    userPaused: boolean;
    enabled: boolean;
    blockedProviders: string[];
    canManage: boolean;
    activeCount: number;
    concurrency: number;
    receiptProfile?: { provider: string; model: string; profileId: string };
}

export interface JobPageDTO {
    jobs: JobDTO[];
    nextCursor: string | null;
}
