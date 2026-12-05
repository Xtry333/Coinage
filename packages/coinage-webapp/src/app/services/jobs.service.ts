import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { ACTIVE_JOB_STATUSES, JobAttemptDTO, JobDTO, JobPageDTO, JobQueueDTO } from '@app/interfaces';
import { firstValueFrom } from 'rxjs';
import { backgroundRequest } from '../loaderGadget/background-request';

@Injectable({ providedIn: 'root' })
export class JobsService {
    public constructor(private readonly http: HttpClient) {}

    public list(params: Record<string, string>) {
        return firstValueFrom(this.http.get<JobPageDTO>('/api/jobs', { params, context: backgroundRequest() }));
    }
    public details(id: string) {
        return firstValueFrom(this.http.get<JobDTO & { attempts: JobAttemptDTO[] }>(`/api/jobs/${id}`, { context: backgroundRequest() }));
    }
    public queue() {
        return this.http.get<JobQueueDTO>('/api/jobs/queue', { context: backgroundRequest() });
    }
    public cancel(id: string) {
        return firstValueFrom(this.http.post<JobDTO>(`/api/jobs/${id}/cancel`, {}));
    }
    public setPaused(paused: boolean, provider?: string, mine = false) {
        return firstValueFrom(
            this.http.post<JobQueueDTO>(`/api/jobs/queue/${paused ? 'pause' : 'resume'}`, { provider, scope: mine ? 'mine' : 'installation' }),
        );
    }
    public stop(mine: boolean) {
        return firstValueFrom(this.http.post<JobQueueDTO>('/api/jobs/cancel-all', { pauseQueue: true, scope: mine ? 'mine' : 'installation' }));
    }
    public retry(id: string, fullRestart: boolean, budget?: number, approvedProfile?: string) {
        return firstValueFrom(
            this.http.post<JobDTO>(`/api/jobs/${id}/retry`, { fullRestart, budget, approvedProfile, requestKey: globalThis.crypto.randomUUID?.() }),
        );
    }
}

export function activeJob(job?: JobDTO) {
    return ACTIVE_JOB_STATUSES.some((status) => status === job?.status);
}

const jobMessages: Record<string, string> = {
    ABORT_UNSETTLED: 'The provider did not stop responding to this attempt. Verify it before resuming the provider.',
    CANCEL_REQUESTED: 'Cancelled by a user.',
    CONFIGURATION_CHANGED: 'Provider settings changed. Approve the current connection before retrying.',
    DEADLINE: 'The job reached its execution time limit.',
    EXECUTION_FAILED: 'Processing failed.',
    IMAGE_MISSING: 'The receipt image is missing.',
    IMAGE_UNREADABLE: 'The saved receipt image could not be opened.',
    INCOMPLETE_STREAM: 'The provider did not finish its response.',
    INVALID_EXTRACTION: 'The provider did not return valid receipt data.',
    INVALID_MATCH: 'The provider did not return a valid match.',
    LEASE_LOST: 'The worker lost its lease before completion.',
    LEGACY_REVIEW_REQUIRED: 'Existing receipt. Review it before starting a new execution.',
    PROVIDER_AUTH: 'Check the provider credentials and resume the provider queue.',
    PROVIDER_BLOCKED: 'The provider queue is paused.',
    PROVIDER_LIMIT: 'The provider rejected the request due to a usage limit. Check the provider before resuming.',
    PROVIDER_UNAVAILABLE: 'The provider is temporarily unavailable.',
    PROVIDER_TRANSPORT: 'The connection to the provider failed.',
    REQUEST_BUDGET_EXHAUSTED: 'The request budget was used. Continue with a new budget or review the receipt manually.',
    REQUEST_TIMEOUT: 'A provider request reached its time limit.',
    SHUTDOWN: 'The API shut down during processing.',
    STREAM_IDLE_TIMEOUT: 'The provider stopped sending data.',
    TARGET_CHANGED: 'The receipt changed before processing could finish.',
};

export function jobMessage(code?: string | null) {
    return code ? (jobMessages[code] ?? code.replaceAll('_', ' ').toLowerCase()) : '';
}
