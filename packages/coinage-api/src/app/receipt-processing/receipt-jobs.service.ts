import { ACTIVE_JOB_STATUSES, JobStatus, ReceiptPendingDTO, ReceiptProcessingStatus, ReceiptStatusDTO, ReceiptUploadResponseDTO } from '@app/interfaces';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { EntityManager } from 'typeorm';

import { ReceiptProcessingStatus as DomainStatus, Receipt } from '../entities/Receipt.entity';
import { JobActor, JobStore } from '../job-management/job-store.service';
import { integerSetting, JobConfig, JobRow, publicJob } from '../job-management/job.types';
import { validExtraction } from './services/providers/local-receipt-ai.provider';
import { publicReceiptProfile } from './services/receipt-profile';

export interface RetryOptions {
    fullRestart?: boolean;
    requestKey?: string;
    budget?: number;
    approvedProfile?: string;
}

@Injectable()
export class ReceiptJobs {
    private readonly defaults: JobConfig = {
        schemaVersion: 1,
        budget: integerSetting('JOBS_REQUEST_BUDGET', 100, 1, 10000),
        maxAttempts: integerSetting('JOBS_MAX_ATTEMPTS', 3, 1, 10),
        deadlineMs: integerSetting('JOBS_DEADLINE_MS', 600000, 1000, 86400000),
    };

    public constructor(private readonly store: JobStore) {}

    private async target(m: EntityManager, id: number, user: JobActor) {
        const receipt = await m.getRepository(Receipt).findOne({ where: { id }, loadEagerRelations: false, lock: { mode: 'pessimistic_write' } });
        if (!receipt) throw new NotFoundException('Receipt not found');
        const current = receipt.aiJobId ? await this.store.find(receipt.aiJobId, m) : undefined;
        if (current) this.store.checkAccess(current, user);
        if (receipt.confirmedTransferIds?.length) throw new ConflictException('Receipt is already confirmed');
        return { receipt, current };
    }

    public async upload(id: number, user: JobActor, hash: string, path: string): Promise<ReceiptUploadResponseDTO & { stored: boolean }> {
        const result = await this.store.locked(async (m) => {
            const { receipt, current } = await this.target(m, id, user);
            if (receipt.imageHash === hash && current) return { receiptId: id, isDuplicate: false, status: this.project(receipt, current), stored: false };
            if (current && this.active(current.status)) throw new ConflictException('Cancel the current job before replacing its image');
            const [duplicate]: { id: number }[] = await m.query('SELECT id FROM receipt WHERE image_hash=$1 AND id<>$2 ORDER BY id LIMIT 1', [hash, id]);
            if (receipt.imageHash === hash && receipt.imagePath && receipt.processingStatus === DomainStatus.DUPLICATE && duplicate) {
                return { receiptId: id, isDuplicate: true, duplicateOfReceiptId: duplicate.id, status: ReceiptProcessingStatus.DUPLICATE, stored: false };
            }
            Object.assign(receipt, {
                imageHash: hash,
                imagePath: path,
                rawAiResponse: null,
                aiExtractedData: null,
                aiJobId: null,
                reviewRevision: randomUUID(),
            });
            if (duplicate) {
                receipt.processingStatus = DomainStatus.DUPLICATE;
                await m.save(receipt);
                return { receiptId: id, isDuplicate: true, duplicateOfReceiptId: duplicate.id, status: ReceiptProcessingStatus.DUPLICATE, stored: true };
            }
            const job = await this.insert(m, receipt, user, {}, null);
            return { receiptId: id, isDuplicate: false, status: this.project(receipt, job), stored: true };
        });
        this.store.events.emit('wake');
        return result;
    }

    public async enqueue(id: number, user: JobActor, options: RetryOptions = {}, sourceId?: string, duplicate = false) {
        const row = await this.store.locked(async (m) => {
            const { receipt, current } = await this.target(m, id, user);
            if (!receipt.imagePath) throw new BadRequestException('Receipt has no image');
            if (options.requestKey) {
                const [previous]: JobRow[] = await m.query('SELECT * FROM job WHERE requested_by=$1 AND request_key=$2', [user.id, options.requestKey]);
                if (previous) {
                    if (previous.target_id !== id || (sourceId && previous.retry_of_job_id !== sourceId)) throw new ConflictException('Key already used');
                    return previous;
                }
            }
            if (sourceId && current?.id !== sourceId) {
                if (current?.retry_of_job_id === sourceId) return current;
                throw new ConflictException('Receipt has a newer execution');
            }
            if (duplicate && current) return current;
            if (duplicate && receipt.processingStatus !== DomainStatus.DUPLICATE) throw new ConflictException('No duplicate awaiting confirmation');
            if (current && this.active(current.status)) {
                if (current.status !== 'BLOCKED') {
                    if (sourceId || options.fullRestart) throw new ConflictException('Job is still active');
                    return current;
                }
                if (current.code === 'REQUEST_BUDGET_EXHAUSTED' && !options.budget) throw new BadRequestException('Specify a new execution budget');
                if (
                    current.code?.startsWith('PROVIDER_') &&
                    (await m.query('SELECT scope FROM job_queue WHERE scope=$1 AND paused', [current.provider])).length
                ) {
                    throw new ConflictException('Resume the provider queue first');
                }
                await m.query(
                    `UPDATE job SET status='CANCELLED',cancel_requested_at=now(),cancelled_by=$2,cancel_reason='EXPLICIT_CONTINUATION',
                    version=version+1,finished_at=now(),updated_at=now() WHERE id=$1`,
                    [current.id, user.id],
                );
            }
            if (current?.status === 'SUCCEEDED' && sourceId && !options.fullRestart) throw new ConflictException('Explicit full reprocess required');
            const profile = publicReceiptProfile();
            if (current && current.config.profileId !== profile.profileId && options.approvedProfile !== profile.profileId) {
                throw new ConflictException('Processing configuration changed. Approve the current local provider on the Jobs page.');
            }
            return this.insert(m, receipt, user, options, current?.id ?? null);
        });
        this.store.events.emit('wake');
        return publicJob(row);
    }

    private async insert(m: EntityManager, receipt: Receipt, user: JobActor, options: RetryOptions, previous: string | null) {
        const { provider, model, profileId } = publicReceiptProfile();
        const raw = (receipt.aiExtractedData as { raw?: unknown } | null)?.raw;
        const resume = !options.fullRestart && validExtraction(raw);
        const config = { ...this.defaults, profileId, budget: options.budget ?? this.defaults.budget };
        const [row]: JobRow[] = await m.query(
            `INSERT INTO job(type,target_id,revision,requested_by,retry_of_job_id,request_key,provider,model,config,status,stage,code)
            SELECT 'RECEIPT_PROCESSING',$1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN paused THEN 'BLOCKED' ELSE 'QUEUED' END,$9,
                CASE WHEN paused THEN 'PROVIDER_BLOCKED' END FROM (SELECT EXISTS(SELECT 1 FROM job_queue WHERE scope=$6 AND paused) AS paused) q RETURNING *`,
            [receipt.id, receipt.imageHash, user.id, previous, options.requestKey, provider, model, config, resume ? 'MATCHING' : 'EXTRACTION'],
        );
        receipt.aiJobId = receipt.reviewRevision = row.id;
        receipt.aiExtractedData = resume ? { raw } : null;
        if (!resume) receipt.rawAiResponse = null;
        receipt.processingStatus = resume ? DomainStatus.EXTRACTED : DomainStatus.PENDING;
        await m.save(receipt);
        return row;
    }

    public async retryJob(id: string, user: JobActor, options: RetryOptions) {
        const row = await this.store.find(id);
        this.store.checkAccess(row, user);
        return this.enqueue(row.target_id, user, options, id);
    }

    public async status(id: number, user: JobActor): Promise<ReceiptStatusDTO> {
        return this.store.db.transaction('REPEATABLE READ', async (manager) => {
            const receipt = await manager.getRepository(Receipt).findOne({ where: { id }, loadEagerRelations: false });
            if (!receipt) throw new NotFoundException('Receipt not found');
            const row = receipt.aiJobId ? await this.store.find(receipt.aiJobId, manager) : undefined;
            const canManageProcessing = !row || row.requested_by === user.id || this.store.isAdmin(user);
            return {
                status: this.project(receipt, row),
                job: row && canManageProcessing ? publicJob(row) : undefined,
                checkpoint: receipt.processingStatus,
                canManageProcessing,
                jobActive: !!row && this.active(row.status),
                reviewRevision: receipt.reviewRevision,
                hasImage: !!receipt.imagePath,
                aiData: receipt.aiExtractedData,
                rawAiResponse: receipt.rawAiResponse,
            };
        });
    }

    public pending(user: JobActor): Promise<ReceiptPendingDTO[]> {
        return this.store.db.query(
            `SELECT target_id AS id,'' AS "imagePath",'PENDING' AS "processingStatus" FROM job
            WHERE status='QUEUED' AND ($1::int IS NULL OR requested_by=$1) ORDER BY created_at`,
            [this.store.isAdmin(user) ? null : user.id],
        );
    }

    private active(status: JobStatus) {
        return ACTIVE_JOB_STATUSES.some((value) => value === status);
    }

    private project(receipt: Receipt, row?: JobRow): ReceiptProcessingStatus {
        if (row?.status === 'RUNNING') return ReceiptProcessingStatus.PROCESSING;
        if (row?.status === 'QUEUED') return ReceiptProcessingStatus.PENDING;
        if (row && row.status !== 'SUCCEEDED') return ReceiptProcessingStatus.PAUSED;
        if (!row && receipt.reviewRevision && [DomainStatus.PENDING, DomainStatus.PROCESSING, DomainStatus.EXTRACTED].includes(receipt.processingStatus))
            return ReceiptProcessingStatus.PAUSED;
        return ReceiptProcessingStatus[receipt.processingStatus];
    }
}
