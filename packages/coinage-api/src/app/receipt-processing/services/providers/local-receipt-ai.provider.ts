import type { ReceiptExtractionDataDTO } from '@app/interfaces';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Category } from '../../../entities/Category.entity';
import { localCapacity, RequestSlots } from '../../../job-management/job-capacity';
import { JobFailure, RequestAdmission, TokenUsage } from '../../../job-management/job.types';
import { getEntityMatchPrompt, getReceiptExtractionPromptPolish } from '../prompts.model';
import type { EntityCandidate, EntityMatchResult, ReceiptAiProvider, ReceiptExtractionResult } from '../receipt-ai.types';
import { localProfile } from '../receipt-profile';

export function validExtraction(data: unknown): data is ReceiptExtractionDataDTO {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    const raw = data as ReceiptExtractionDataDTO;
    const date = raw.date;
    const dateMs = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN;
    return (
        (raw.amount != null || raw.contractor != null || raw.date != null || !!raw.items?.length || !!raw.rawText || !!raw.description) &&
        (date == null || (Number.isFinite(dateMs) && new Date(dateMs).toISOString().slice(0, 10) === date)) &&
        (raw.confidence == null || (Number.isFinite(raw.confidence) && raw.confidence >= 0 && raw.confidence <= 1)) &&
        (raw.amount == null || Number.isFinite(raw.amount)) &&
        [raw.contractor, raw.date, raw.description, raw.rawText].every((value) => value == null || typeof value === 'string') &&
        (raw.items == null ||
            (Array.isArray(raw.items) &&
                raw.items.length <= 2000 &&
                raw.items.every(
                    (item) =>
                        item &&
                        typeof item.name === 'string' &&
                        !!item.name.trim() &&
                        Number.isFinite(item.price) &&
                        (item.quantity == null || (Number.isFinite(item.quantity) && item.quantity >= 0)) &&
                        (item.quantityUnit == null || typeof item.quantityUnit === 'string'),
                )))
    );
}

export abstract class LocalReceiptAiProvider implements ReceiptAiProvider {
    private readonly slots = new RequestSlots(localCapacity());
    protected constructor(
        protected readonly profile: ReturnType<typeof localProfile>,
        private readonly availabilityPath: string,
    ) {}

    public async isAvailable(signal?: AbortSignal): Promise<boolean> {
        const timeout = AbortSignal.timeout(5000);
        try {
            const response = await fetch(`${this.profile.baseUrl}${this.availabilityPath}`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
            await response.body?.cancel();
            return response.ok;
        } catch {
            signal?.throwIfAborted();
            return false;
        }
    }

    public async extractReceiptData(imagePath: string, context?: RequestAdmission): Promise<ReceiptExtractionResult> {
        context?.signal.throwIfAborted();
        let image: string;
        try {
            image = (await readFile(join(process.cwd(), imagePath), { signal: context?.signal })).toString('base64');
        } catch {
            context?.signal.throwIfAborted();
            throw new JobFailure('IMAGE_UNREADABLE');
        }
        const rawResponse = await this.slots.use(context?.signal, () =>
            this.infer(getReceiptExtractionPromptPolish(new Date().toISOString().slice(0, 10)), this.profile.extractionMs, context, image),
        );
        const data = this.parse(rawResponse);
        if (!validExtraction(data)) throw new JobFailure('INVALID_EXTRACTION');
        return { data, rawResponse };
    }

    public async resolveEntityMatch(
        query: string,
        candidates: EntityCandidate[],
        categories?: Category[],
        context?: RequestAdmission,
    ): Promise<EntityMatchResult | null> {
        const prompt = getEntityMatchPrompt(query, candidates, categories?.map((c) => c.name) ?? []);
        const result = this.parse(
            await this.slots.use(context?.signal, () => this.infer(prompt, this.profile.matchingMs, context)),
        ) as EntityMatchResult | null;
        if (
            !result ||
            !Number.isFinite(result.confidence) ||
            result.confidence < 0 ||
            result.confidence > 1 ||
            (result.matchedId !== null && !candidates.some((c) => c.id === result.matchedId))
        )
            throw new JobFailure('INVALID_MATCH');
        return result.matchedId === null ? null : result;
    }

    private async infer(prompt: string, ms: number, ctx?: RequestAdmission, image?: string) {
        ctx?.signal.throwIfAborted();
        await ctx?.admit();
        const timeout = AbortSignal.timeout(ms);
        const signal = ctx ? AbortSignal.any([ctx.signal, timeout]) : timeout;
        try {
            signal.throwIfAborted();
            const result = await this.request(prompt, signal, image);
            signal.throwIfAborted();
            const reported: TokenUsage = {};
            for (const key of ['total', 'input', 'output', 'reasoning'] as const) {
                const count = result.usage?.[key];
                if (count != null && Number.isSafeInteger(count) && count >= 0 && count <= 2147483647) reported[key] = count;
            }
            if (Object.keys(reported).length) await ctx?.usage(reported);
            return result.content;
        } catch (error) {
            ctx?.signal.throwIfAborted();
            if (timeout.aborted) throw new JobFailure('REQUEST_TIMEOUT', 'TIMED_OUT');
            if (error instanceof JobFailure) throw error;
            throw new JobFailure('PROVIDER_TRANSPORT', 'WAITING_RETRY');
        }
    }

    protected async checkResponse(response: Response) {
        if (response.ok) return;
        await response.body?.cancel();
        if ([401, 403].includes(response.status)) throw new JobFailure('PROVIDER_AUTH', 'BLOCKED', true);
        if (response.status === 429 || response.status >= 500) {
            const retry = response.headers?.get('retry-after');
            const after = retry && !Number.isNaN(Number(retry)) ? Number(retry) * 1000 : Date.parse(retry ?? '') - Date.now();
            const delay = Number.isFinite(after) ? Math.max(0, after) : 0;
            if (response.status === 429) throw new JobFailure('PROVIDER_LIMIT', 'BLOCKED', true, delay);
            throw new JobFailure('PROVIDER_UNAVAILABLE', 'WAITING_RETRY', false, delay);
        }
        throw new JobFailure('PROVIDER_REJECTED_REQUEST');
    }

    protected abstract request(prompt: string, signal: AbortSignal, image?: string): Promise<{ content: string; usage?: TokenUsage }>;

    private parse(raw: string): unknown {
        try {
            return JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '').trim());
        } catch {
            throw new JobFailure('INVALID_RESPONSE');
        }
    }
}
