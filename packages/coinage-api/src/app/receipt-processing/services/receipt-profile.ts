import { createHash } from 'node:crypto';

import { integerSetting } from '../../job-management/job.types';

export function localProfile(provider = process.env['RECEIPT_AI_PROVIDER'] ?? 'lmstudio') {
    const ollama = provider === 'ollama';
    const model = ollama ? (process.env['OLLAMA_MODEL'] ?? 'llava') : (process.env['LM_STUDIO_MODEL'] ?? 'qwen/qwen3.5-9b');
    const baseUrl = ollama ? (process.env['OLLAMA_BASE_URL'] ?? 'http://localhost:11434') : (process.env['LM_STUDIO_BASE_URL'] ?? 'http://192.168.50.176:1234');
    const extractionMs = integerSetting('OLLAMA_TIMEOUT_MS', 600000, 1, 86400000);
    const matchingMs = integerSetting('OLLAMA_RESOLVE_TIMEOUT_MS', 120000, 1, 86400000);
    const idleMs = integerSetting('LM_STUDIO_IDLE_TIMEOUT_MS', 120000, 1, 86400000);
    const profileId = createHash('sha256')
        .update(JSON.stringify([provider, model, baseUrl, extractionMs, matchingMs, idleMs]))
        .digest('hex');
    return { provider, model, baseUrl, profileId, extractionMs, matchingMs, idleMs };
}

export function publicReceiptProfile() {
    const { provider, model, profileId } = localProfile();
    return { provider, model, profileId };
}
