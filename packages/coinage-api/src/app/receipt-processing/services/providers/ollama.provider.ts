import { JobFailure } from '../../../job-management/job.types';
import { localProfile } from '../receipt-profile';
import { LocalReceiptAiProvider } from './local-receipt-ai.provider';

export class OllamaProvider extends LocalReceiptAiProvider {
    public constructor() {
        super(localProfile('ollama'), '/api/tags');
    }

    protected async request(prompt: string, signal: AbortSignal, base64Image?: string) {
        const response = await fetch(`${this.profile.baseUrl}/api/generate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: this.profile.model,
                prompt,
                images: base64Image === undefined ? undefined : [base64Image],
                stream: false,
                format: 'json',
            }),
            signal,
        });
        await this.checkResponse(response);
        let result;
        try {
            result = await response.json();
        } catch {
            signal.throwIfAborted();
            throw new JobFailure('INVALID_RESPONSE');
        }
        if (result?.done !== true || result.done_reason === 'length' || typeof result.response !== 'string') throw new JobFailure('INVALID_RESPONSE');
        return {
            content: result.response,
            usage: { input: result.prompt_eval_count, output: result.eval_count, total: result.prompt_eval_count + result.eval_count },
        };
    }
}
