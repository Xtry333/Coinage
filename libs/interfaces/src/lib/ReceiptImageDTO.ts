import type { JobDTO } from './JobDTO';

export interface ReceiptStatusDTO {
    status: ReceiptProcessingStatus;
    checkpoint?: string;
    job?: JobDTO;
    jobActive?: boolean;
    canManageProcessing?: boolean;
    reviewRevision?: string | null;
    aiData?: object | null;
    rawAiResponse?: string | null;
    hasImage?: boolean;
}

export enum ReceiptProcessingStatus {
    NONE = 'NONE',
    PENDING = 'PENDING',
    PROCESSING = 'PROCESSING',
    EXTRACTED = 'EXTRACTED',
    PROCESSED = 'PROCESSED',
    DUPLICATE = 'DUPLICATE',
    ERROR = 'ERROR',
    PAUSED = 'PAUSED',
}

export interface ReceiptUploadResponseDTO {
    receiptId: number;
    isDuplicate: boolean;
    duplicateOfReceiptId?: number;
    status: ReceiptProcessingStatus;
}

export interface ReceiptPendingDTO {
    id: number;
    imagePath: string;
    processingStatus: ReceiptProcessingStatus;
    uploadedAt?: string;
}

export interface ReceiptAiExtractedData {
    date?: string;
    amount?: number;
    contractor?: string;
    description?: string;
    items?: Array<{ name: string; price: number; quantity?: number }>;
    rawText?: string;
    confidence?: number;
}
