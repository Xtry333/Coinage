import type { ReceiptExtractionDataDTO } from '@app/interfaces';

import type { Category } from '../../entities/Category.entity';
import type { RequestAdmission } from '../../job-management/job.types';

export interface EntityCandidate {
    id: number;
    name: string;
    score: number;
}

export interface EntityMatchResult {
    matchedId: number | null;
    confidence: number;
}

export interface ReceiptExtractionResult {
    data: ReceiptExtractionDataDTO;
    rawResponse: string;
}

export interface ReceiptAiProvider {
    isAvailable(signal?: AbortSignal): Promise<boolean>;
    extractReceiptData(imagePath: string, context?: RequestAdmission): Promise<ReceiptExtractionResult>;
    resolveEntityMatch(query: string, candidates: EntityCandidate[], categories?: Category[], context?: RequestAdmission): Promise<EntityMatchResult | null>;
}
