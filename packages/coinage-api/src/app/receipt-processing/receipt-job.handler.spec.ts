import { createSpyFromClass } from 'jest-auto-spies';
import { EntityManager } from 'typeorm';

import { JobExecutor } from '../job-management/job-executor.service';
import type { JobContext } from '../job-management/job.types';
import { ReceiptJobHandler } from './receipt-job.handler';
import { ReceiptNormalizationService } from './services/receipt-normalization.service';
import { publicReceiptProfile } from './services/receipt-profile';

it('retains the saved extraction when matching fails and resumes without another extraction', async () => {
    const raw = { amount: 12.5 };
    const receipt = { id: 4, imagePath: 'uploads/test.jpg', aiExtractedData: null };
    const update = jest.fn(async (_entity, _id, values) => Object.assign(receipt, values));
    const manager = { update, getRepository: () => ({ findOneOrFail: async () => receipt }) } as unknown as EntityManager;
    const ctx = {
        job: { config: publicReceiptProfile(), target_id: 4, stage: 'EXTRACTION' },
        checkpoint: (write: (m: EntityManager) => Promise<unknown>) => write(manager),
    } as unknown as JobContext;
    const provider = {
        isAvailable: jest.fn(),
        extractReceiptData: jest.fn().mockResolvedValue({ data: raw, rawResponse: 'saved OCR' }),
        resolveEntityMatch: jest.fn(),
    };
    const normalization = createSpyFromClass(ReceiptNormalizationService);
    normalization.normalize.mockRejectedValueOnce(new Error('matching unavailable'));
    const handler = new ReceiptJobHandler(createSpyFromClass(JobExecutor), provider, normalization);
    await expect(handler.execute(ctx)).rejects.toThrow('matching unavailable');
    expect(receipt).toMatchObject({ processingStatus: 'EXTRACTED', aiExtractedData: { raw } });
    ctx.job.stage = 'MATCHING';
    const write = await handler.execute(ctx);
    await write(manager);
    expect(receipt).toMatchObject({ processingStatus: 'PROCESSED' });
    expect(provider.extractReceiptData).toHaveBeenCalledTimes(1);
});
