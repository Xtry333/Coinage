const assert = require('node:assert/strict');
const { createHash, generateKeyPairSync, sign } = require('node:crypto');
const { test } = require('node:test');

const { getAccessToken, newAuthorization, probe, readCallback, readResponseStream, respond, verifyIdentity } = require('./chatgpt-feasibility.cjs');

test('dynamic authorization requests direct plan scopes and uses fresh state, nonce and S256', () => {
    const hostId = 'urn:uuid:706b5dc4-70af-4922-83d7-f6d55e75060c';
    const redirect = 'http://127.0.0.1:39535/auth/callback';
    const authorization = newAuthorization(hostId, redirect);
    const params = authorization.url.searchParams;
    assert.equal(authorization.url.origin, 'https://auth.openai.com');
    assert.equal(params.get('client_id'), 'dynamic_agent_client');
    assert.equal(params.get('ext_agent_host_id'), hostId);
    assert.equal(params.get('redirect_uri'), redirect);
    assert.equal(params.get('resource'), 'https://api.openai.com/v1');
    assert.match(params.get('scope'), /\bresource\.invoke\b.*\bchatgpt\.tokens\.use\.direct\b/);
    assert.equal(params.get('code_challenge_method'), 'S256');
    assert.equal(params.get('code_challenge'), createHash('sha256').update(authorization.verifier).digest('base64url'));
    const next = newAuthorization(hostId, redirect);
    for (const key of ['state', 'nonce', 'verifier']) assert.notEqual(next[key], authorization[key]);
});

test('callback validates state before using a code or processing a denial', () => {
    assert.equal(readCallback(new URLSearchParams('state=wrong&error=access_denied'), 'expected'), null);
    assert.equal(readCallback(new URLSearchParams('state=expected&state=expected&code=sample&client_id=oaiapp_test'), 'expected'), null);
    assert.throws(() => readCallback(new URLSearchParams('state=expected&error=access_denied'), 'expected'), /authorization was denied/);
    assert.throws(() => readCallback(new URLSearchParams('state=expected&code=sample&client_id=dynamic_agent_client'), 'expected'), /issued client ID/);
    assert.deepEqual(readCallback(new URLSearchParams('state=expected&code=sample&client_id=oaiapp_test'), 'expected'), {
        code: 'sample',
        clientId: 'oaiapp_test',
    });
});

test('requires a valid signature, issued-client audience, issuer, expiry and nonce', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const key = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', use: 'sig' };
    const now = Math.floor(Date.now() / 1000);
    const claims = { sub: 'account', iss: 'https://auth.openai.com', aud: 'oaiapp_test', nonce: 'nonce', iat: now, exp: now + 60 };
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const makeToken = (overrides = {}, alg = 'RS256') => {
        const content = `${encode({ kid: key.kid, alg })}.${encode({ ...claims, ...overrides })}`;
        return `${content}.${sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url')}`;
    };

    assert.equal(verifyIdentity(makeToken(), [key], 'oaiapp_test', 'nonce'), 'account');
    for (const overrides of [{ aud: 'other' }, { iss: 'https://example.com' }, { exp: now - 1 }, { nonce: 'unexpected' }]) {
        assert.throws(() => verifyIdentity(makeToken(overrides), [key], 'oaiapp_test', 'nonce'), /could not be verified/);
    }
    const [header, payload] = makeToken().split('.');
    assert.throws(() => verifyIdentity(`${header}.${payload}.AAAA`, [key], 'oaiapp_test', 'nonce'), /could not be verified/);
    assert.throws(() => verifyIdentity(makeToken({}, 'none'), [key], 'oaiapp_test', 'nonce'), /could not be verified/);
});

test('identity-only consent, expired credentials and invalid bearer tokens cannot reach inference', () => {
    const registration = {
        access_token: 'test-access-token',
        refresh_token: 'test-refresh-token',
        token_type: 'Bearer',
        scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
        expiresAt: Date.now() + 60_000,
    };
    assert.equal(getAccessToken(registration), 'test-access-token');
    assert.throws(() => getAccessToken({ ...registration, scope: 'openid profile email' }), /required ChatGPT plan usage/);
    assert.throws(() => getAccessToken({ ...registration, expiresAt: 0 }), /incomplete or expired/);
    assert.throws(() => getAccessToken({ ...registration, access_token: 'test-access-token\n' }), /incomplete or expired/);
});

const packet = (event) => `event: ${event.type}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`;
const done = { type: 'response.completed', response: { status: 'completed' } };
const partial = { type: 'response.output_text.delta', delta: '{"name":"chleb żytni"}' };

test('reads text deltas across split SSE framing and UTF-8 bytes, requiring completion', async () => {
    const bytes = Buffer.from(packet(partial) + packet(done));
    async function* splitStream() {
        for (const byte of bytes) yield Uint8Array.of(byte);
    }
    assert.equal(await readResponseStream(splitStream(), 'Image'), partial.delta);
});

test('rejects partial, incomplete, refused and malformed streams and redacts provider errors', async () => {
    const quota = { type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'do not log' } } };
    for (const [end, reason] of [
        ['', /before successful completion/],
        [packet(quota), /plan usage limit reached/],
        [packet({ type: 'response.incomplete' }), /did not complete/],
        [packet({ type: 'response.refusal.done' }), /refused/],
        ['data: malformed\n\n', SyntaxError],
    ]) {
        await assert.rejects(readResponseStream([Buffer.from(packet(partial) + end)], 'Image', { requestId: 'req_safe' }), reason);
    }
    await assert.rejects(readResponseStream([Buffer.from(packet(quota))], 'Image', { requestId: 'arbitrary text' }), (error) => {
        assert.doesNotMatch(error.message, /do not log|arbitrary text/);
        return true;
    });
});

test('sends plan usage to the official Responses route with streaming and storage disabled', async (t) => {
    const content = [{ type: 'input_image', image_url: 'data:image/png;base64,fixture' }];
    const format = { type: 'json_schema' };
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
        return new Response(packet(partial) + packet(done), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
    });
    assert.equal(await respond('Image', 'test-access-token', 'chosen-model', content, format), partial.delta);
    const [url, options] = fetch.mock.calls[0].arguments;
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(options.headers.Authorization, 'Bearer test-access-token');
    assert.equal(options.redirect, 'error');
    assert.deepEqual(JSON.parse(options.body), {
        model: 'chosen-model',
        input: [{ role: 'user', content }],
        store: false,
        stream: true,
        text: { format },
    });
});

test('accepts a completed Responses stream with a mislabeled content type', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => {
        return new Response(packet(partial) + packet(done), { headers: { 'Content-Type': 'application/json' } });
    });
    assert.equal(await respond('Text', 'test-access-token', 'chosen-model', 'test'), partial.delta);
});

test('rejects HTML and non-streaming JSON with safe HTTP diagnostics', async (t) => {
    for (const [mediaType, body, reason] of [
        ['text/html', '<html>private gateway page</html>', /Received an HTML page/],
        ['application/json', JSON.stringify({ status: 'completed', output_text: 'private model text' }), /Received a JSON document/],
        [
            'application/json',
            JSON.stringify({ error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'private error text' } }),
            /ChatGPT plan usage limit reached/,
        ],
    ]) {
        const fetch = t.mock.method(globalThis, 'fetch', async () => {
            return new Response(body, {
                headers: { 'Content-Type': `${mediaType}; extra=private-header`, 'openai-request-id': 'req_safe' },
            });
        });
        await assert.rejects(respond('Text', 'test-access-token', 'chosen-model', 'test'), (error) => {
            assert.ok(error.message.includes(`HTTP 200, Content-Type: ${mediaType}`));
            assert.match(error.message, reason);
            assert.match(error.message, /Request ID: req_safe/);
            assert.doesNotMatch(error.message, /private|test-access-token/);
            return true;
        });
        assert.equal(fetch.mock.callCount(), 1);
        fetch.mock.restore();
    }
});

test('does not retry HTTP usage limits or outages and identifies explicit structured output rejection', async (t) => {
    for (const [status, error, expected] of [
        [429, { code: 'subscription_sharing_usage_limit_exceeded' }, /plan usage limit reached/],
        [503, { code: 'subscription_sharing_usage_unavailable' }, /temporarily unavailable/],
        [
            400,
            { code: 'subscription_sharing_unsupported_capability', param: 'text.format' },
            (failure) => {
                assert.equal(failure.unsupportedFormat, true);
                return true;
            },
        ],
    ]) {
        const fetch = t.mock.method(globalThis, 'fetch', async () => {
            return Response.json({ error }, { status });
        });
        await assert.rejects(respond('Text', 'test-access-token', 'chosen-model', 'test'), expected);
        assert.equal(fetch.mock.callCount(), 1);
        fetch.mock.restore();
    }
});

test('probes text, inline receipt image and strict schema separately', async (t) => {
    const extraction = JSON.stringify({
        date: '2026-03-17',
        contractor: 'Sklep Testowy',
        amount: 8.5,
        items: [{ name: 'Chleb', quantity: 2, price: 4.25 }],
    });
    const output = ['COINAGE', extraction, extraction];
    const requests = [];
    t.mock.method(console, 'log', () => undefined);
    t.mock.method(globalThis, 'fetch', async (_url, options) => {
        requests.push(JSON.parse(options.body));
        const delta = output.shift();
        return new Response(packet({ type: 'response.output_text.delta', delta }) + packet(done), {
            headers: { 'Content-Type': 'text/event-stream' },
        });
    });

    await probe('test-access-token', { textModel: 'test-text', imageModel: 'test-image' });

    assert.deepEqual(
        requests.map(({ model }) => model),
        ['test-text', 'test-image', 'test-image'],
    );
    const image = requests[1].input[0].content[1];
    assert.equal(image.type, 'input_image');
    assert.match(image.image_url, /^data:image\/png;base64,iVBORw0KGgo/);
    assert.equal(requests[1].text, undefined);
    assert.equal(requests[2].text.format.type, 'json_schema');
    assert.equal(requests[2].text.format.strict, true);
});
