import { makeCategory } from '@coinage-app/test/mock-generators/receipt-normalization.mock';
import { readFile } from 'node:fs/promises';

import { TransferTypeEnum } from '../../entities/Category.entity';
import { createReceiptAiProvider } from './receipt-ai.provider';
import type { ReceiptAiProvider } from './receipt-ai.types';

jest.mock('node:fs/promises', () => ({ readFile: jest.fn() }));

// ─── Helpers ──────────────────────────────────────────────────────────────────

const OLLAMA_BASE_URL = 'http://localhost:11434';
const LM_STUDIO_BASE_URL = 'http://localhost:1234';

function makeCandidate(id: number, name: string, score = 0.8) {
    return { id, name, score };
}

/** Simulate a successful Ollama native API response */
function mockOllamaFetchOk(body: object) {
    return jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue({ done: true, response: JSON.stringify(body) }),
    } as unknown as Response);
}

/** Simulate LM Studio's streamed OpenAI-compatible response, including split SSE lines. */
function mockLMStudioFetchOk(body: object) {
    const content = JSON.stringify(body);
    const midpoint = Math.floor(content.length / 2);
    const events = [content.slice(0, midpoint), content.slice(midpoint)]
        .map((part) => `data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`)
        .join('');
    const bytes = new TextEncoder().encode(`${events}data: [DONE]\n\n`);
    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            controller.enqueue(bytes.subarray(0, 19));
            controller.enqueue(bytes.subarray(19));
            controller.close();
        },
    });
    return jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        body: stream,
    } as unknown as Response);
}

function mockFetchError() {
    return jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Network error'));
}

function mockFetchNotOk(status = 500) {
    return jest.spyOn(global, 'fetch').mockResolvedValueOnce({ ok: false, status } as unknown as Response);
}

describe('receipt AI provider selection', () => {
    const originalEnv = process.env;

    beforeEach(() => {
        process.env = { ...originalEnv };
        for (const key of [
            'RECEIPT_AI_PROVIDER',
            'OLLAMA_BASE_URL',
            'OLLAMA_MODEL',
            'OLLAMA_TIMEOUT_MS',
            'OLLAMA_RESOLVE_TIMEOUT_MS',
            'LM_STUDIO_BASE_URL',
            'LM_STUDIO_MODEL',
        ]) {
            delete process.env[key];
        }
        // No test should fall through to the developer's real AI server.
        jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Unexpected fetch call'));
    });

    afterEach(() => {
        jest.restoreAllMocks();
        process.env = originalEnv;
    });

    it('rejects unknown provider setting values', () => {
        process.env['RECEIPT_AI_PROVIDER'] = 'typo';
        expect(createReceiptAiProvider).toThrow('Invalid RECEIPT_AI_PROVIDER');
        expect(fetch).not.toHaveBeenCalled();
    });

    it('rejects ChatGPT until the feasibility gate is complete', () => {
        process.env['RECEIPT_AI_PROVIDER'] = 'chatgpt';
        expect(createReceiptAiProvider).toThrow('feasibility verification');
        expect(fetch).not.toHaveBeenCalled();
    });

    it.each(['ollama', 'lmstudio'])('preserves extraction payload and review data for %s', async (provider) => {
        process.env['RECEIPT_AI_PROVIDER'] = provider;
        const fixture = Buffer.from('mock receipt bytes');
        jest.mocked(readFile).mockResolvedValue(fixture);
        const data = { amount: 8.5, items: [{ name: 'Chleb', price: 4.25, quantity: 2, quantityUnit: null }] };
        const fetchSpy = provider === 'ollama' ? mockOllamaFetchOk(data) : mockLMStudioFetchOk(data);

        await expect(createReceiptAiProvider().extractReceiptData('uploads/test.jpg')).resolves.toEqual({
            data,
            rawResponse: JSON.stringify(data),
        });

        const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
        const image = fixture.toString('base64');
        if (provider === 'ollama') {
            expect(body.images).toEqual([image]);
            expect(body.prompt).toContain('Polish Receipt Data Extraction Specialist');
        } else {
            expect(body.messages[0].content).toEqual([
                { type: 'text', text: expect.stringContaining('Polish Receipt Data Extraction Specialist') },
                { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${image}` } },
            ]);
        }
    });

    // ── Ollama provider ────────────────────────────────────────────────────────

    describe('Ollama provider', () => {
        let service: ReceiptAiProvider;

        beforeEach(() => {
            process.env['RECEIPT_AI_PROVIDER'] = 'ollama';
            process.env['OLLAMA_BASE_URL'] = OLLAMA_BASE_URL;
            process.env['OLLAMA_MODEL'] = 'llava';
            service = createReceiptAiProvider();
        });

        describe('resolveEntityMatch()', () => {
            it('returns parsed matchedId and confidence on success', async () => {
                mockOllamaFetchOk({ matchedId: 42, confidence: 0.9 });

                const result = await service.resolveEntityMatch('Biedronka', [makeCandidate(42, 'Biedronka')]);

                expect(result).toEqual({ matchedId: 42, confidence: 0.9 });
            });

            it('propagates network failure', async () => {
                mockFetchError();

                await expect(service.resolveEntityMatch('Biedronka', [makeCandidate(1, 'Lidl')])).rejects.toThrow('PROVIDER_TRANSPORT');
            });

            it('classifies Ollama unavailability', async () => {
                mockFetchNotOk(503);

                await expect(service.resolveEntityMatch('Biedronka', [makeCandidate(1, 'Lidl')])).rejects.toThrow('PROVIDER_UNAVAILABLE');
            });

            it('rejects invalid JSON', async () => {
                jest.spyOn(global, 'fetch').mockResolvedValueOnce({
                    ok: true,
                    json: jest.fn().mockResolvedValue({ done: true, response: 'not json at all' }),
                } as unknown as Response);

                await expect(service.resolveEntityMatch('Biedronka', [makeCandidate(1, 'Lidl')])).rejects.toThrow('INVALID_RESPONSE');
            });

            it('strips markdown code fences before parsing', async () => {
                jest.spyOn(global, 'fetch').mockResolvedValueOnce({
                    ok: true,
                    json: jest.fn().mockResolvedValue({ done: true, response: '```json\n{"matchedId": 7, "confidence": 0.8}\n```' }),
                } as unknown as Response);

                const result = await service.resolveEntityMatch('test', [makeCandidate(7, 'test')]);

                expect(result).toEqual({ matchedId: 7, confidence: 0.8 });
            });

            it('sends request to the correct Ollama endpoint', async () => {
                const fetchSpy = mockOllamaFetchOk({ matchedId: null, confidence: 0 });

                await service.resolveEntityMatch('query', [makeCandidate(1, 'item')]);

                expect(fetchSpy).toHaveBeenCalledWith(`${OLLAMA_BASE_URL}/api/generate`, expect.objectContaining({ method: 'POST' }));
            });

            it('includes each candidate id and name in the prompt', async () => {
                const fetchSpy = mockOllamaFetchOk({ matchedId: null, confidence: 0 });

                await service.resolveEntityMatch('query', [makeCandidate(10, 'Biedronka'), makeCandidate(11, 'Lidl')]);

                const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
                expect(body.prompt).toContain('10 | Biedronka');
                expect(body.prompt).toContain('11 | Lidl');
            });

            it('includes category names in the prompt when provided', async () => {
                const fetchSpy = mockOllamaFetchOk({ matchedId: null, confidence: 0 });
                const categories = [makeCategory(1, 'Groceries', TransferTypeEnum.OUTCOME), makeCategory(2, 'Dairy', TransferTypeEnum.OUTCOME)];

                await service.resolveEntityMatch('Mleko', [makeCandidate(1, 'Mleko UHT')], categories);

                const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
                expect(body.prompt).toContain('Groceries');
                expect(body.prompt).toContain('Dairy');
            });

            it('does not include category hint when no categories are provided', async () => {
                const fetchSpy = mockOllamaFetchOk({ matchedId: null, confidence: 0 });

                await service.resolveEntityMatch('query', [makeCandidate(1, 'item')]);

                const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
                expect(body.prompt).not.toContain('Available categories');
            });

            it('requests json format and disables streaming', async () => {
                const fetchSpy = mockOllamaFetchOk({ matchedId: null, confidence: 0 });

                await service.resolveEntityMatch('query', [makeCandidate(1, 'item')]);

                const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
                expect(body.format).toBe('json');
                expect(body.stream).toBe(false);
            });
        });

        describe('isAvailable()', () => {
            it('checks the Ollama /api/tags endpoint', async () => {
                const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({ ok: true } as Response);

                await service.isAvailable();

                expect(fetchSpy).toHaveBeenCalledWith(`${OLLAMA_BASE_URL}/api/tags`, expect.anything());
            });

            it('returns false when the endpoint is unreachable', async () => {
                mockFetchError();
                expect(await service.isAvailable()).toBe(false);
            });
        });
    });

    // ── LM Studio provider ─────────────────────────────────────────────────────

    describe('LM Studio provider', () => {
        let service: ReceiptAiProvider;

        beforeEach(() => {
            process.env['RECEIPT_AI_PROVIDER'] = 'lmstudio';
            process.env['LM_STUDIO_BASE_URL'] = LM_STUDIO_BASE_URL;
            process.env['LM_STUDIO_MODEL'] = 'lmstudio-community/llava-1.6';
            service = createReceiptAiProvider();
        });

        describe('resolveEntityMatch()', () => {
            it('returns parsed matchedId and confidence on success', async () => {
                mockLMStudioFetchOk({ matchedId: 5, confidence: 0.95 });

                const result = await service.resolveEntityMatch('Lidl', [makeCandidate(5, 'Lidl')]);

                expect(result).toEqual({ matchedId: 5, confidence: 0.95 });
            });

            it('sends request to LM Studio /v1/chat/completions', async () => {
                const fetchSpy = mockLMStudioFetchOk({ matchedId: null, confidence: 0 });

                await service.resolveEntityMatch('query', [makeCandidate(1, 'item')]);

                expect(fetchSpy).toHaveBeenCalledWith(`${LM_STUDIO_BASE_URL}/v1/chat/completions`, expect.objectContaining({ method: 'POST' }));
            });

            it('uses messages array format instead of prompt field', async () => {
                const fetchSpy = mockLMStudioFetchOk({ matchedId: null, confidence: 0 });

                await service.resolveEntityMatch('query', [makeCandidate(1, 'item')]);

                const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
                expect(body.messages).toBeDefined();
                expect(body.messages[0].role).toBe('user');
                expect(body.prompt).toBeUndefined();
            });

            it('requests streaming output', async () => {
                const fetchSpy = mockLMStudioFetchOk({ matchedId: null, confidence: 0 });

                await service.resolveEntityMatch('query', [makeCandidate(1, 'item')]);

                const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
                expect(body.stream).toBe(true);
            });

            it('includes candidate ids and names in the message content', async () => {
                const fetchSpy = mockLMStudioFetchOk({ matchedId: null, confidence: 0 });

                await service.resolveEntityMatch('Biedronka', [makeCandidate(10, 'Biedronka'), makeCandidate(11, 'Lidl')]);

                const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
                const content = body.messages[0].content as string;
                expect(content).toContain('10 | Biedronka');
                expect(content).toContain('11 | Lidl');
            });

            it('propagates network failure', async () => {
                mockFetchError();
                await expect(service.resolveEntityMatch('query', [makeCandidate(1, 'item')])).rejects.toThrow('PROVIDER_TRANSPORT');
            });

            it('propagates HTTP failure', async () => {
                mockFetchNotOk(503);
                await expect(service.resolveEntityMatch('query', [makeCandidate(1, 'item')])).rejects.toThrow('PROVIDER_UNAVAILABLE');
            });
        });

        describe('isAvailable()', () => {
            it('defaults to LM Studio when no provider is configured', async () => {
                delete process.env['RECEIPT_AI_PROVIDER'];
                const defaultService = createReceiptAiProvider();
                const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({ ok: true } as Response);

                expect(await defaultService.isAvailable()).toBe(true);
                expect(fetchSpy).toHaveBeenCalledWith(`${LM_STUDIO_BASE_URL}/v1/models`, expect.anything());
            });

            it('checks the LM Studio /v1/models endpoint', async () => {
                const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({ ok: true } as Response);

                await service.isAvailable();

                expect(fetchSpy).toHaveBeenCalledWith(`${LM_STUDIO_BASE_URL}/v1/models`, expect.anything());
            });

            it('returns false when LM Studio is unreachable', async () => {
                mockFetchError();
                expect(await service.isAvailable()).toBe(false);
            });
        });
    });

    it.each(['ollama', 'lmstudio'])('aborts the actual %s matching fetch', async (provider) => {
        process.env['RECEIPT_AI_PROVIDER'] = provider;
        const controller = new AbortController();
        const ctx = { signal: controller.signal, admit: jest.fn(), usage: jest.fn(), progress: jest.fn() };
        jest.spyOn(global, 'fetch').mockImplementationOnce(async (_url, init) => {
            const signal = init!.signal!;
            controller.abort(new Error('user cancelled'));
            signal.throwIfAborted();
            throw new Error('fetch was not aborted');
        });
        await expect(createReceiptAiProvider().resolveEntityMatch('q', [], undefined, ctx)).rejects.toThrow('user cancelled');
        expect(ctx.admit).toHaveBeenCalledTimes(1);
    });

    it.each(['idle', 'hard', 'incomplete'])('rejects %s LM Studio streams', async (mode) => {
        process.env['LM_STUDIO_IDLE_TIMEOUT_MS'] = mode === 'idle' ? '20' : '1000';
        process.env['OLLAMA_RESOLVE_TIMEOUT_MS'] = mode === 'hard' ? '50' : '1000';
        let chunks: ReturnType<typeof setInterval> | undefined;
        const stream = new ReadableStream<Uint8Array>({
            start(controller) {
                if (mode === 'hard') chunks = setInterval(() => controller.enqueue(new TextEncoder().encode(': keepalive\n')), 5);
                if (mode === 'incomplete') controller.close();
            },
            cancel() {
                clearInterval(chunks);
            },
        });
        jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response(stream));
        try {
            await expect(createReceiptAiProvider().resolveEntityMatch('q', [])).rejects.toThrow(
                { idle: 'STREAM_IDLE_TIMEOUT', hard: 'REQUEST_TIMEOUT', incomplete: 'INCOMPLETE_STREAM' }[mode],
            );
        } finally {
            clearInterval(chunks);
        }
    });

    describe('availability timeout cleanup', () => {
        it.each(['success', 'http-error', 'network-error'])('clears its timer after %s', async (outcome) => {
            jest.useFakeTimers();
            try {
                if (outcome === 'network-error') {
                    mockFetchError();
                } else {
                    jest.spyOn(global, 'fetch').mockResolvedValueOnce({ ok: outcome === 'success' } as Response);
                }

                expect(await createReceiptAiProvider().isAvailable()).toBe(outcome === 'success');
                expect(jest.getTimerCount()).toBe(0);
            } finally {
                jest.useRealTimers();
            }
        });
    });
});
