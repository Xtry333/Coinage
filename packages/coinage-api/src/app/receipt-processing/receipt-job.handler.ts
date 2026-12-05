import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { Receipt, ReceiptProcessingStatus } from '../entities/Receipt.entity';
import { JobExecutor } from '../job-management/job-executor.service';
import { JobContext, JobFailure, JobHandler, JobRow } from '../job-management/job.types';
import { validExtraction } from './services/providers/local-receipt-ai.provider';
import { RECEIPT_AI } from './services/receipt-ai.provider';
import type { ReceiptAiProvider } from './services/receipt-ai.types';
import { ReceiptNormalizationService } from './services/receipt-normalization.service';
import { publicReceiptProfile } from './services/receipt-profile';

@Injectable()
export class ReceiptJobHandler implements JobHandler, OnModuleInit {
    public constructor(
        private readonly executor: JobExecutor,
        @Inject(RECEIPT_AI) private readonly ai: ReceiptAiProvider,
        private readonly normalization: ReceiptNormalizationService,
    ) {}

    public onModuleInit() {
        this.executor.register('RECEIPT_PROCESSING', this);
    }

    public async validateTarget(m: EntityManager, job: JobRow) {
        const [target] = await m.query(
            `SELECT id FROM receipt WHERE id=$1 AND ai_job_id=$2 AND image_hash IS NOT DISTINCT FROM $3
            AND COALESCE(cardinality(confirmed_transfer_ids),0)=0 FOR UPDATE`,
            [job.target_id, job.id, job.revision],
        );
        if (!target) throw new JobFailure('TARGET_CHANGED', 'INTERRUPTED');
    }

    public async execute(ctx: JobContext) {
        const { job } = ctx;
        const selected = publicReceiptProfile();
        if (job.config.profileId !== selected.profileId) throw new JobFailure('CONFIGURATION_CHANGED', 'BLOCKED');
        const receipt = await ctx.checkpoint((m) => m.getRepository(Receipt).findOneOrFail({ where: { id: job.target_id }, loadEagerRelations: false }));
        let raw = (receipt.aiExtractedData as { raw?: unknown } | null)?.raw;
        if (!(job.stage === 'MATCHING' && validExtraction(raw))) {
            if (!receipt.imagePath) throw new JobFailure('IMAGE_MISSING');
            const result = await this.ai.extractReceiptData(receipt.imagePath, ctx);
            if (!validExtraction(result.data)) throw new JobFailure('INVALID_EXTRACTION');
            await ctx.checkpoint(
                (m) =>
                    m.update(Receipt, receipt.id, {
                        processingStatus: ReceiptProcessingStatus.EXTRACTED,
                        aiExtractedData: { raw: result.data },
                        rawAiResponse: result.rawResponse,
                    }),
                'MATCHING',
            );
            raw = result.data;
        }
        if (!validExtraction(raw)) throw new JobFailure('INVALID_EXTRACTION');
        const normalized = await this.normalization.normalize(raw, ctx);
        return async (m: EntityManager) => {
            await m.update(Receipt, receipt.id, { processingStatus: ReceiptProcessingStatus.PROCESSED, aiExtractedData: { raw, normalized } });
        };
    }
}
