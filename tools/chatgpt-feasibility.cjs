const { spawn, spawnSync } = require('node:child_process');
const { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify } = require('node:crypto');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { homedir } = require('node:os');
const { join } = require('node:path');
const { createInterface } = require('node:readline/promises');
const { parseArgs } = require('node:util');

const issuer = 'https://auth.openai.com';
const resource = 'https://api.openai.com/v1';
const scopes = ['openid', 'profile', 'email', 'offline_access', 'resource.invoke', 'chatgpt.tokens.use.direct'];
const callbackPath = '/auth/callback';
const maxBodyBytes = 2 * 1024 * 1024;
const usageUrl = 'https://chatgpt.com/settings/usage';

// 240×128 PNG, a fabricated Polish receipt: date, shop, 2 × bread at 4.25 PLN, total 8.50 PLN.
const sampleReceipt =
    'iVBORw0KGgoAAAANSUhEUgAAAPAAAACAAQAAAAAdDNn+AAAC10lEQVR4nO3WsW/TQBQG8EQZvNUzDPEGGwMDVODmJFaGbh1gQapEBwZAGWhJhI06MMJagfDI34BU1a06ZEG9galSpThC5LbG4aTmjK/3obuQ5NxEkWBBKrnJ0k95fu/zXewS5q7S/8tJzuK06kBUQlkrpY2MEJv3GzROqxXNabWU3M3iAkeNKB6oPkAiDsquZB+DAudxPFCZ5gEo3cmOLnAwYg7aPv78pdBa62cQp1VdPEw1v/9e4I6AaQ0klERzv8DypS7u6uLwaPv4IS+wapB4oGCY0vbx/SKjEVtMd54Uec/MbbhHactfL3LYoGFa1RwmHk38b0U+yNmIBaGp5PxPntiCLxl3lHcoPaTKg3pVnuJQuGXhIWm6EDP4ZItuceCIMPwIsilWdXY+ANqE4Wwmt84ZEBEKFfBp5k6WEHyoeTNZnt3OE895t+ceqIBNcZZucBY52zGbybzPWK+Nt/EAKqBTzDijrI02mc00oxGLzNwqiKZT23RLqYdk00XqzuAmKYkAqfCQumSK560FXz7umIvtaBdhqndDC5KUrd1iLsqGPQBvIFyLT/RbTa1Eu4i43qifkFNiHaJA+XqPjvg6UGSsQMJwG1AbFxjYgUToD1tTDKCVCUvgcMQeYA6z1VoGsFFxCmQMIGLC3Iw6ZlGGCuSEGfC1yBIWU92aNTfjmb7hOLUAvknNGabG+sKxQw1U02TuDDPX7Mx5Ytaf1yw+nM+t+WytBf8TTjjzJbAvUTUfiS6Ee2h9iNa7vgyw7w9ZViDc1xOO6t3lLAAdMUeOZYt592pu+MaYmwV+kJMJbyBXFrd4d43Hmq+Zk+5C1J5NuMO7a4MY+03cGnW+dG/Cst59/CLSg900xdeBo6UJq3r39JEHKnHnd2s4rVmp1bvK4nMO9KzW9p4fqadUsz/8NQe15g43l9SqZmfIlb7wrNQOZFWt9sas3L4gVuZTa3EEF4y/4V/mzvk6S5jCvQAAAABJRU5ErkJggg==';

class ProbeError extends Error {}

class ResponsesError extends ProbeError {
    constructor(message, unsupportedFormat) {
        super(message);
        this.unsupportedFormat = unsupportedFormat;
    }
}

async function getHostId() {
    // This directory contains only an opaque host ID. Grants live in memory.
    const directory = join(homedir(), '.coinage-chatgpt-probe');
    const path = join(directory, 'host-id');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    try {
        await writeFile(path, `urn:uuid:${randomUUID()}\n`, { flag: 'wx', mode: 0o600 });
    } catch (error) {
        if (error.code !== 'EEXIST') throw error;
    }
    const value = (await readFile(path, 'utf8')).trim();
    if (!/^urn:uuid:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value)) {
        throw new ProbeError('The saved feasibility host ID is invalid.');
    }
    return value;
}

function newAuthorization(hostId, redirectUri) {
    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const url = new URL(`${issuer}/api/accounts/authorize`);
    url.search = new URLSearchParams({
        client_id: 'dynamic_agent_client',
        agent_name_hint: 'Coinage',
        ext_agent_host_id: hostId,
        response_type: 'code',
        redirect_uri: redirectUri,
        scope: scopes.join(' '),
        resource,
        state,
        nonce,
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    return { url, state, nonce, verifier, redirectUri };
}

function readCallback(query, expectedState) {
    const state = Buffer.from(query.get('state') ?? '');
    const expected = Buffer.from(expectedState);
    if (query.getAll('state').length !== 1 || state.length !== expected.length || !timingSafeEqual(state, expected)) return null;
    if (query.has('error')) throw new ProbeError('ChatGPT authorization was denied or could not be completed.');
    const clientId = query.get('client_id');
    const code = query.get('code');
    if (
        query.getAll('client_id').length !== 1 ||
        !/^[a-zA-Z0-9._-]{1,200}$/.test(clientId ?? '') ||
        clientId === 'dynamic_agent_client' ||
        query.getAll('code').length !== 1 ||
        !code
    ) {
        throw new ProbeError('ChatGPT did not return a valid authorization code and issued client ID.');
    }
    return { code, clientId };
}

async function signIn(hostId) {
    const callback = Promise.withResolvers();
    let authorization;
    let callbackUrl;
    let consumed = false;
    const server = createServer((request, response) => {
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('Referrer-Policy', 'no-referrer');
        response.setHeader('Content-Type', 'text/plain; charset=utf-8');
        if (consumed || request.method !== 'GET' || request.headers.host !== callbackUrl?.host) {
            response.writeHead(404).end();
            return;
        }
        try {
            const url = new URL(request.url, callbackUrl);
            const result = url.origin === callbackUrl.origin && url.pathname === callbackPath ? readCallback(url.searchParams, authorization.state) : null;
            if (!result) {
                response.writeHead(400).end('Invalid Coinage authorization callback.');
                return;
            }
            consumed = true;
            response.end('Coinage received the authorization callback. Return to the terminal.');
            callback.resolve(result);
        } catch (error) {
            consumed = true;
            response.writeHead(400).end('Coinage could not complete sign-in. Return to the terminal.');
            callback.reject(error instanceof ProbeError ? error : new ProbeError('ChatGPT returned an invalid callback.'));
        }
    });
    server.setTimeout(5000, (socket) => socket.destroy());
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const timeout = setTimeout(() => callback.reject(new ProbeError('ChatGPT sign-in timed out.')), 5 * 60_000);
    try {
        callbackUrl = new URL(`http://127.0.0.1:${server.address().port}${callbackPath}`);
        authorization = newAuthorization(hostId, callbackUrl.href);
        const [command, ...args] =
            process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler'] : [process.platform === 'darwin' ? 'open' : 'xdg-open'];
        const browser = spawn(command, [...args, authorization.url.href], { stdio: 'ignore' });
        browser.once('error', () => callback.reject(new ProbeError('Could not open the system browser.')));
        browser.once('exit', (code) => {
            if (code !== 0) callback.reject(new ProbeError('Could not open the system browser.'));
        });
        browser.unref();
        console.log('Continue with ChatGPT in your system browser. Select the intended account and workspace.');
        const { code, clientId } = await callback.promise;
        return await exchangeCode(code, clientId, authorization);
    } finally {
        clearTimeout(timeout);
        server.close();
    }
}

async function readJson(body) {
    const chunks = [];
    let bytes = 0;
    if (!body) throw new ProbeError('OpenAI returned an empty response.');
    for await (const chunk of body) {
        bytes += chunk.length;
        if (bytes > maxBodyBytes) throw new ProbeError('The response exceeded the feasibility size limit.');
        chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function verifyIdentity(token, keys, clientId, nonce) {
    const invalid = new ProbeError('The OpenAI ID token could not be verified.');
    try {
        const parts = token.split('.');
        if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) throw invalid;
        const [headerPart, claimsPart, signature] = parts;
        const header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
        if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.crit !== undefined) throw invalid;
        const [key, duplicate] = keys.filter(
            (key) =>
                key.kid === header.kid && key.kty === 'RSA' && (key.use === undefined || key.use === 'sig') && (key.alg === undefined || key.alg === 'RS256'),
        );
        if (!key || duplicate) throw invalid;
        const valid = verify(
            'RSA-SHA256',
            Buffer.from(`${headerPart}.${claimsPart}`),
            createPublicKey({ key, format: 'jwk' }),
            Buffer.from(signature, 'base64url'),
        );
        if (!valid) throw invalid;

        const claims = JSON.parse(Buffer.from(claimsPart, 'base64url').toString('utf8'));
        const now = Math.floor(Date.now() / 1000);
        if (
            claims.iss !== issuer ||
            !(claims.aud === clientId || (Array.isArray(claims.aud) && claims.aud.length === 1 && claims.aud[0] === clientId)) ||
            (claims.azp !== undefined && claims.azp !== clientId) ||
            !Number.isSafeInteger(claims.exp) ||
            claims.exp <= now ||
            !Number.isSafeInteger(claims.iat) ||
            claims.iat > now + 5 ||
            (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now + 5)) ||
            claims.nonce !== nonce ||
            typeof claims.sub !== 'string' ||
            !claims.sub.trim()
        ) {
            throw invalid;
        }
        return claims.sub;
    } catch {
        throw invalid;
    }
}

function getAccessToken(registration) {
    const { token_type: tokenType, access_token: token, refresh_token: refreshToken, scope, expiresAt } = registration;
    if (typeof scope !== 'string' || !scopes.every((required) => scope.split(/\s+/).includes(required))) {
        throw new ProbeError('The authorization did not grant the required ChatGPT plan usage and session scopes.');
    }
    if (
        typeof tokenType !== 'string' ||
        tokenType.toLowerCase() !== 'bearer' ||
        typeof token !== 'string' ||
        !/^[A-Za-z0-9._~+/-]+=*$/.test(token) ||
        typeof refreshToken !== 'string' ||
        !refreshToken ||
        !Number.isSafeInteger(expiresAt) ||
        expiresAt <= Date.now()
    ) {
        throw new ProbeError('The OAuth session is incomplete or expired.');
    }
    return token;
}

async function exchangeCode(code, clientId, authorization) {
    const response = await fetch(`${issuer}/api/accounts/oauth/token`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: clientId,
            code,
            code_verifier: authorization.verifier,
            redirect_uri: authorization.redirectUri,
            resource,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new ProbeError(`OpenAI rejected the authorization-code exchange (HTTP ${response.status}).`);
    const { token_type, access_token, refresh_token, scope, id_token, expires_in } = await readJson(response.body);
    if (!Number.isSafeInteger(expires_in) || expires_in <= 0) throw new ProbeError('The OAuth session has an invalid expiry.');
    const expiresAt = Date.now() + expires_in * 1000;
    const jwks = await fetch(`${issuer}/.well-known/jwks.json`, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (!jwks.ok) throw new ProbeError('Could not retrieve OpenAI’s signing keys.');
    const { keys } = await readJson(jwks.body);
    const subject = verifyIdentity(id_token, keys, clientId, authorization.nonce);
    const registration = { clientId, subject, issuer, id_token, token_type, access_token, refresh_token, scope, expiresAt };
    getAccessToken(registration);
    return registration;
}

function responseInfo(response) {
    const mediaType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    return {
        status: response.status,
        mediaType: /^[a-z0-9!#$&^_.+-]{1,48}\/[a-z0-9!#$&^_.+-]{1,48}$/.test(mediaType ?? '') ? mediaType : 'missing or unrecognized',
        requestId: response.headers.get('x-request-id') ?? response.headers.get('openai-request-id'),
    };
}

function responsesFailure(stage, { code, status, mediaType, requestId, param, reason } = {}) {
    const kind = {
        subscription_sharing_usage_limit_exceeded: `ChatGPT plan usage limit reached. See ${usageUrl}.`,
        subscription_sharing_usage_unavailable: 'ChatGPT plan usage is temporarily unavailable.',
        subscription_sharing_user_not_eligible: 'The selected ChatGPT account or workspace is ineligible.',
        subscription_sharing_unsupported_capability: 'The selected model or route does not support this capability.',
        subscription_sharing_route_not_supported: 'The route does not accept ChatGPT plan usage.',
    };
    const detail = typeof code === 'string' && Object.hasOwn(kind, code) ? kind[code] : (reason ?? 'OpenAI did not complete the request.');
    const id = /^req_[a-zA-Z0-9_-]{1,100}$/.test(requestId ?? '') ? ` Request ID: ${requestId}.` : '';
    const context = status ? ` (HTTP ${status}${mediaType ? `, Content-Type: ${mediaType}` : ''})` : '';
    const unsupportedFormat =
        status === 400 &&
        ['subscription_sharing_unsupported_capability', 'unsupported_parameter', 'unsupported_value'].includes(code) &&
        (param === 'text' || (typeof param === 'string' && (param === 'text.format' || param.startsWith('text.format.'))));
    return new ResponsesError(`${stage}${context}: ${detail}${id}`, unsupportedFormat);
}

function unexpectedResponse(stage, info, preview) {
    let data;
    try {
        data = JSON.parse(preview);
    } catch {
        // The diagnostic preview can be truncated or contain a non-JSON gateway response.
    }

    let reason = 'Expected a Responses event stream but received no Responses events.';
    if (info.mediaType === 'text/html' || /^\s*<(?:!doctype html|html\b)/i.test(preview)) {
        reason = 'Received an HTML page instead of a Responses event stream.';
    } else if (data !== undefined || info.mediaType === 'application/json' || info.mediaType?.endsWith('+json')) {
        reason = 'Received a JSON document instead of a Responses event stream.';
    }
    return responsesFailure(stage, { ...info, code: data?.error?.code, param: data?.error?.param, reason });
}

async function listModels(token) {
    const response = await fetch(`${resource}/models`, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw responsesFailure('Model discovery', responseInfo(response));
    const { models } = await readJson(response.body);
    if (!Array.isArray(models)) throw new ProbeError('OpenAI returned an invalid ChatGPT plan usage model catalog.');
    const available = models.filter(
        (model) => model?.visibility === 'list' && typeof model.slug === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}$/.test(model.slug),
    );
    if (!available.length) throw new ProbeError('The account has no selectable models in the ChatGPT plan usage catalog.');
    return available.map(({ slug }) => slug);
}

async function readResponseStream(body, stage, info = {}, onChunk) {
    if (!body) throw responsesFailure(stage, { ...info, reason: 'Empty Responses stream.' });
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let text = '';
    let buffer = '';
    let preview = '';
    let receivedEvent = false;
    let bytes = 0;
    for await (const chunk of body) {
        onChunk?.();
        bytes += chunk.byteLength;
        if (bytes > maxBodyBytes) throw new ProbeError(`${stage}: Responses stream exceeded the feasibility size limit.`);
        const decoded = decoder.decode(chunk, { stream: true });
        if (!receivedEvent && preview.length < 8192) preview += decoded.slice(0, 8192 - preview.length);
        buffer += decoded;
        let boundary;
        while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
            const packet = buffer.slice(0, boundary.index);
            buffer = buffer.slice(boundary.index + boundary[0].length);
            const data = packet
                .split(/\r?\n/)
                .filter((line) => line.startsWith('data:'))
                .map((line) => line.slice(5).replace(/^ /, ''))
                .join('\n');
            if (!data || data === '[DONE]') continue;
            const event = JSON.parse(data);
            if (typeof event?.type !== 'string') throw responsesFailure(stage, { ...info, reason: 'Malformed Responses event.' });
            receivedEvent = true;
            switch (event.type) {
                case 'response.output_text.delta':
                    if (typeof event.delta !== 'string') throw responsesFailure(stage, { ...info, reason: 'Malformed output text.' });
                    text += event.delta;
                    if (text.length > 64 * 1024) throw new ProbeError(`${stage}: output text exceeded the feasibility size limit.`);
                    break;
                case 'response.completed':
                    if (event.response?.status !== 'completed' || !text.trim()) throw responsesFailure(stage, info);
                    return text.trim();
                case 'response.failed':
                case 'response.incomplete':
                case 'error':
                    throw responsesFailure(stage, { ...info, code: event.response?.error?.code ?? event.code });
                case 'response.refusal.delta':
                case 'response.refusal.done':
                    throw new ProbeError(`${stage}: the model refused the request.`);
            }
        }
    }
    if (!receivedEvent) throw unexpectedResponse(stage, info, preview);
    throw responsesFailure(stage, { ...info, reason: 'The stream ended before successful completion.' });
}

async function respond(stage, token, model, content, format) {
    const inactivity = new AbortController();
    const timer = setTimeout(() => inactivity.abort(), 60_000);
    const signal = AbortSignal.any([inactivity.signal, AbortSignal.timeout(120_000)]);
    let info;
    try {
        const response = await fetch(`${resource}/responses`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
            body: JSON.stringify({
                model,
                input: [{ role: 'user', content }],
                store: false,
                stream: true,
                text: format ? { format } : undefined,
            }),
            redirect: 'error',
            signal,
        });
        info = responseInfo(response);
        if (!response.ok) {
            const error = await readJson(response.body).catch(() => undefined);
            const reason = typeof error?.detail === 'string' ? 'OpenAI rejected the request before opening a stream.' : undefined;
            throw responsesFailure(stage, { ...info, code: error?.error?.code, param: error?.error?.param, reason });
        }
        if (info.mediaType === 'text/html') {
            await response.body?.cancel();
            throw unexpectedResponse(stage, info, '');
        }
        // Require valid Responses events and completion even when the stream is mislabeled.
        return await readResponseStream(response.body, stage, info, () => timer.refresh());
    } catch (error) {
        if (error instanceof ProbeError) throw error;
        const reason = signal.aborted ? 'The Responses request timed out.' : 'Network error or malformed response.';
        throw responsesFailure(stage, { ...info, reason });
    } finally {
        clearTimeout(timer);
    }
}

const extractionFormat = {
    type: 'json_schema',
    name: 'receipt_probe',
    strict: true,
    schema: {
        type: 'object',
        properties: {
            date: { type: 'string' },
            contractor: { type: 'string' },
            amount: { type: 'number' },
            items: {
                type: 'array',
                items: {
                    type: 'object',
                    properties: { name: { type: 'string' }, quantity: { type: 'number' }, price: { type: 'number' } },
                    required: ['name', 'quantity', 'price'],
                    additionalProperties: false,
                },
            },
        },
        required: ['date', 'contractor', 'amount', 'items'],
        additionalProperties: false,
    },
};

async function probe(token, { textModel, imageModel }) {
    const text = await respond('Text', token, textModel, 'Reply with exactly the word COINAGE.');
    if (text !== 'COINAGE') throw new ProbeError('Text: the model did not return the expected marker.');
    console.log(`Text passed (${textModel}).`);

    const input = [
        {
            type: 'input_text',
            text: 'Read this synthetic Polish receipt. Return only JSON with date (YYYY-MM-DD), contractor (store name), amount (number in PLN), and items (objects with name in Polish, quantity and unit price as price).',
        },
        { type: 'input_image', image_url: `data:image/png;base64,${sampleReceipt}` },
    ];
    function checkExtraction(raw, stage) {
        let result;
        try {
            result = JSON.parse(raw);
        } catch {
            throw new ProbeError(`${stage}: the model did not return valid JSON.`);
        }
        const [item] = Array.isArray(result?.items) ? result.items : [];
        if (
            result?.date !== '2026-03-17' ||
            result.amount !== 8.5 ||
            typeof result.contractor !== 'string' ||
            result.contractor.toUpperCase() !== 'SKLEP TESTOWY' ||
            Object.keys(result).length !== 4 ||
            !item ||
            result.items.length !== 1 ||
            typeof item.name !== 'string' ||
            item.name.toUpperCase() !== 'CHLEB' ||
            item.quantity !== 2 ||
            item.price !== 4.25 ||
            Object.keys(item).length !== 3
        ) {
            throw new ProbeError(`${stage}: the model did not read the expected synthetic receipt fields.`);
        }
    }
    checkExtraction(await respond('Image', token, imageModel, input), 'Image');
    console.log(`Image and JSON extraction passed (${imageModel}).`);
    try {
        checkExtraction(await respond('Structured output', token, imageModel, input, extractionFormat), 'Structured output');
        console.log(`Strict JSON Schema passed (${imageModel}).`);
    } catch (error) {
        if (!(error instanceof ResponsesError) || !error.unsupportedFormat) throw error;
        console.log('The route rejected text.format. Use strict runtime JSON validation if proceeding with this model.');
    }
}

function runOnPi(pi, script, mode, input) {
    const result = spawnSync(
        'ssh',
        ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', '--', pi, 'node', script, mode],
        {
            input,
            stdio: ['pipe', 'inherit', 'inherit'],
            timeout: 420_000,
            windowsHide: true,
        },
    );
    if (result.status !== 0) throw new ProbeError('The private Pi feasibility command did not complete successfully.');
}

async function selectModels(models) {
    if (!process.stdin.isTTY) throw new ProbeError('Run the feasibility check in an interactive terminal.');
    console.log(`Models available: ${models.join(', ')}`);
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    try {
        const textModel = (await terminal.question('Text model slug: ')).trim();
        const imageModel = (await terminal.question('Image-capable model slug (Enter to use the text model): ')).trim() || textModel;
        if (!models.includes(textModel) || !models.includes(imageModel)) throw new ProbeError('Choose exact model slugs from the account catalog.');
        return { textModel, imageModel };
    } finally {
        terminal.close();
    }
}

async function main() {
    const { values } = parseArgs({
        options: {
            help: { type: 'boolean' },
            run: { type: 'boolean' },
            pi: { type: 'string' },
            'pi-script': { type: 'string' },
            'init-pi': { type: 'boolean' },
            'receive-pi': { type: 'boolean' },
        },
    });
    if (values['init-pi']) {
        await getHostId();
        return;
    }
    if (values['receive-pi']) {
        await getHostId();
        if (process.stdin.isTTY) throw new ProbeError('The Pi receiver is only for the protected SSH stream.');
        const { registration, selection } = await readJson(process.stdin);
        const token = getAccessToken(registration);
        const models = await listModels(token);
        if (!models.includes(selection.textModel) || !models.includes(selection.imageModel)) {
            throw new ProbeError('The selected models are unavailable from the Pi.');
        }
        await probe(token, selection);
        return;
    }
    if (values.help || !values.run) {
        console.log('Usage: node tools/chatgpt-feasibility.cjs --run [--pi user@host --pi-script /absolute/path/chatgpt-feasibility.cjs]');
        console.log(`Before running, disable app credit use and automatic credit purchases at ${usageUrl}. Only synthetic inputs are sent.`);
        return;
    }

    const { pi, 'pi-script': script } = values;
    if (!process.stdin.isTTY) throw new ProbeError('Run the feasibility check in an interactive terminal.');
    if ((pi || script) && (!/^[\w][\w.@-]*$/.test(pi ?? '') || !/^\/[\w/.-]+\.cjs$/.test(script ?? ''))) {
        throw new ProbeError('Provide a verified SSH destination and the absolute path to the Pi probe script.');
    }
    if (pi) runOnPi(pi, script, '--init-pi', '');
    try {
        const registration = await signIn(await getHostId());
        const token = getAccessToken(registration);
        console.log('ChatGPT plan usage grant verified.');
        const selection = await selectModels(await listModels(token));
        await probe(token, selection);
        if (pi) {
            console.log('Checking the selected ChatGPT registration from the private Pi over SSH.');
            runOnPi(pi, script, '--receive-pi', JSON.stringify({ registration, selection }));
        }
    } finally {
        console.log(`Verify subscription attribution and no credit charge in ${usageUrl}.`);
        console.log('If Coinage was added, remove the temporary connection in ChatGPT settings when testing is complete.');
    }
}

if (require.main === module) {
    main().catch((error) => {
        console.error(error instanceof ProbeError ? error.message : 'Feasibility check failed. Check terminal arguments, local permissions, and connectivity.');
        process.exitCode = 1;
    });
}

module.exports = { newAuthorization, readCallback, verifyIdentity, getAccessToken, readResponseStream, respond, probe };
