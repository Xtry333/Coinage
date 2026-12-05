import { LmStudioProvider } from './providers/lm-studio.provider';
import { OllamaProvider } from './providers/ollama.provider';
import type { ReceiptAiProvider } from './receipt-ai.types';

export const RECEIPT_AI = Symbol('RECEIPT_AI');

export function createReceiptAiProvider(): ReceiptAiProvider {
    switch (process.env['RECEIPT_AI_PROVIDER'] ?? 'lmstudio') {
        case 'ollama':
            return new OllamaProvider();
        case 'lmstudio':
            return new LmStudioProvider();
        case 'chatgpt':
            throw new Error('ChatGPT receipt processing is unavailable pending subscription feasibility verification (G0).');
        default:
            throw new Error('Invalid RECEIPT_AI_PROVIDER. Supported values: ollama, lmstudio.');
    }
}
