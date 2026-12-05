import { JobFailure, TokenUsage } from '../../../job-management/job.types';
import { localProfile } from '../receipt-profile';
import { LocalReceiptAiProvider } from './local-receipt-ai.provider';

export class LmStudioProvider extends LocalReceiptAiProvider {
    public constructor() {
        super(localProfile('lmstudio'), '/v1/models');
    }

    protected async request(prompt: string, parent: AbortSignal, image?: string) {
        const idle = new AbortController();
        const signal = AbortSignal.any([parent, idle.signal]);
        const expire = () => idle.abort(new JobFailure('STREAM_IDLE_TIMEOUT', 'TIMED_OUT'));
        let timer = setTimeout(expire, this.profile.idleMs);
        const content =
            image === undefined
                ? prompt
                : [
                      { type: 'text', text: prompt },
                      { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${image}` } },
                  ];
        let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
        const cancel = () => {
            void reader?.cancel().catch(() => undefined);
        };
        try {
            const response = await fetch(`${this.profile.baseUrl}/v1/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal,
                body: JSON.stringify({ model: this.profile.model, stream: true, messages: [{ role: 'user', content }] }),
            });
            await this.checkResponse(response);
            if (!response.body) throw new JobFailure('EMPTY_STREAM');
            reader = response.body.getReader();
            signal.addEventListener('abort', cancel, { once: true });
            let buffer = '',
                text = '';
            let usage: TokenUsage | undefined;
            const decoder = new TextDecoder();
            for (;;) {
                signal.throwIfAborted();
                const { done, value } = await reader.read();
                signal.throwIfAborted();
                buffer += done ? decoder.decode() + '\n' : decoder.decode(value, { stream: true });
                clearTimeout(timer);
                timer = setTimeout(expire, this.profile.idleMs);
                const lines = buffer.split('\n');
                buffer = lines.pop()!;
                for (const line of lines) {
                    if (!line.startsWith('data:')) continue;
                    const data = line.slice(5).trim();
                    if (data === '[DONE]') return { content: text, usage };
                    let chunk;
                    try {
                        chunk = JSON.parse(data);
                    } catch {
                        throw new JobFailure('INVALID_STREAM');
                    }
                    if (chunk.error || (chunk.choices?.[0]?.finish_reason && chunk.choices[0].finish_reason !== 'stop'))
                        throw new JobFailure('INCOMPLETE_STREAM');
                    text += chunk.choices?.[0]?.delta?.content ?? '';
                    if (chunk.usage)
                        usage = {
                            total: chunk.usage.total_tokens,
                            input: chunk.usage.prompt_tokens,
                            output: chunk.usage.completion_tokens,
                            reasoning: chunk.usage.completion_tokens_details?.reasoning_tokens,
                        };
                }
                if (done) throw new JobFailure('INCOMPLETE_STREAM');
                if (text.length + buffer.length > 2000000) throw new JobFailure('OUTPUT_TOO_LARGE');
            }
        } finally {
            clearTimeout(timer);
            signal.removeEventListener('abort', cancel);
            cancel();
            reader?.releaseLock();
        }
    }
}
