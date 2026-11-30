const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const hasShell = spawnSync('sh', ['-c', 'command -v mktemp'], { encoding: 'utf8' }).status === 0;
const shellOptions = { skip: !hasShell && 'Requires sh and standard Unix utilities on PATH' };
const archiveName = 'CoinageData-2026-11-29.zip';

function setup(t, running = 'coinage-db\ncoinage-api\n') {
    const parent = path.join(os.tmpdir(), 'opencode');
    fs.mkdirSync(parent, { recursive: true });
    const root = fs.mkdtempSync(path.join(parent, 'coinage pi backup test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.writeFileSync(path.join(root, 'backup.sh'), fs.readFileSync(path.join(__dirname, '../docker/backup-pi.sh'), 'utf8').replace(/\r\n/g, '\n'));
    fs.writeFileSync(path.join(root, '.env'), 'COINAGE_POSTGRES_PASSWORD=do-not-archive-this\n');
    fs.writeFileSync(path.join(root, 'compose.yaml'), 'services: {}\n');
    fs.mkdirSync(path.join(root, 'data/pg/18'), { recursive: true });
    fs.mkdirSync(path.join(root, 'data/uploads/receipts'), { recursive: true });
    fs.writeFileSync(path.join(root, 'data/pg/18/PG_VERSION'), '18\n');
    fs.writeFileSync(path.join(root, 'data/uploads/receipts/receipt.txt'), 'receipt data\n');
    fs.writeFileSync(path.join(root, 'data/.hidden'), 'hidden data\n');
    fs.writeFileSync(path.join(root, 'running-services'), running);
    fs.mkdirSync(path.join(root, 'bin'));
    const commands = {
        date: '#!/bin/sh\nprintf "2026-11-29\\n"\n',
        docker: `#!/bin/sh
printf 'docker %s\\n' "$*" >> events
[ "$1" = compose ] || exit 99
[ "$2" = --env-file ] && [ "$3" = ./.env ] && [ "$4" = -f ] && [ "$5" = ./compose.yaml ] || exit 98
shift 5
case "$1" in
    config) [ ! -f fail-config ] ;;
    ps)
        if [ -f fail-stopped-query ] && [ -f stopped ]; then exit 1; fi
        case "$*" in
            *paused*) if [ -f unstable-services ]; then cat unstable-services; fi ;;
            *) cat running-services ;;
        esac ;;
    stop)
        [ ! -f fail-stop ] || exit 1
        : > stopped
        if [ ! -f stay-running ]; then : > running-services; fi ;;
    start)
        [ ! -f fail-start ] || exit 1
        printf '%s\\n' "$*" > restarted-services ;;
    *) exit 97 ;;
esac
`,
        // No real Docker or archiving in unit tests. Verify the source directory,
        // ZIP flags and stopped state, and simulate failures after partial output.
        zip: `#!/bin/sh
printf 'zip %s\\n' "$*" >> events
[ ! -s running-services ] || exit 96
[ "$1" = -q ] && [ "$2" = -r ] && [ "$3" = -y ] && [ "$4" = -MM ] && [ "$6" = data ] || exit 95
find "$6" -type f > "$5"
if [ -f fail-zip ]; then exit 1; fi
if [ -f interrupt-zip ]; then kill -TERM "$PPID"; exit 143; fi
if [ -f collide-zip ]; then printf 'keep concurrent backup' > "./backup/${archiveName}"; fi
`,
        chown: '#!/bin/sh\nprintf "chown %s\\n" "$*" >> events\n',
    };
    for (const [name, content] of Object.entries(commands)) fs.writeFileSync(path.join(root, 'bin', name), content, { mode: 0o755 });
    return root;
}

function backup(root, { cwd = root, env = {} } = {}) {
    const result = spawnSync(
        'sh',
        ['-c', 'mock_bin=$(CDPATH= cd -- "$BACKUP_TEST_ROOT/bin" && pwd); PATH="$mock_bin:$PATH"; export PATH; sh "$BACKUP_TEST_ROOT/backup.sh"'],
        {
            cwd,
            env: { ...process.env, BACKUP_TEST_ROOT: root.replace(/\\/g, '/'), SUDO_UID: '', SUDO_GID: '', ...env },
            encoding: 'utf8',
        },
    );
    if (result.error) throw result.error;
    const events = path.join(root, 'events');
    return { ...result, calls: fs.existsSync(events) ? fs.readFileSync(events, 'utf8').trim().split('\n') : [] };
}

function assertClean(root, files = []) {
    assert.deepEqual(fs.readdirSync(path.join(root, 'backup')).sort(), [...files].sort());
}

function assertRestarted(result) {
    assert.match(result.calls.at(-1), / start coinage-db coinage-api$/);
    assert.ok(!result.calls.at(-1).includes('coinage-webapp'));
}

test('Pi backup stops before archiving all data, uses a dated ZIP, and restarts only previously running services', shellOptions, (t) => {
    const root = setup(t);
    const result = backup(root, { cwd: path.dirname(root) });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`Backup created: ./backup/${archiveName}`));
    const zipIndex = result.calls.findIndex((call) => call.startsWith('zip '));
    assert.ok(result.calls.findIndex((call) => call.endsWith(' stop --timeout 60')) < zipIndex);
    assert.match(result.calls[zipIndex - 1], / ps --services --status running$/);
    assert.match(result.calls[zipIndex], /^zip -q -r -y -MM \.\/backup\/\.coinage-data\.[^/]+\/data\.zip data$/);
    assertRestarted(result);
    const archive = fs.readFileSync(path.join(root, 'backup', archiveName), 'utf8');
    assert.ok(archive.includes('data/pg/18/PG_VERSION'));
    assert.ok(archive.includes('data/uploads/receipts/receipt.txt'));
    assert.ok(archive.includes('data/.hidden'));
    assert.ok(!archive.includes('.env'));
    assert.equal(fs.readFileSync(path.join(root, 'data/pg/18/PG_VERSION'), 'utf8'), '18\n');
    assertClean(root, [archiveName]);
});

test('an offline deployment stays offline after backup', shellOptions, (t) => {
    const root = setup(t, '');
    const result = backup(root);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!result.calls.some((call) => / (stop|start) /.test(call)));
    assertClean(root, [archiveName]);
});

test('an existing same-day backup is never overwritten and containers are not stopped', shellOptions, (t) => {
    const root = setup(t);
    fs.mkdirSync(path.join(root, 'backup'));
    fs.writeFileSync(path.join(root, 'backup', archiveName), 'keep existing backup');
    const result = backup(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Backup already exists/);
    assert.ok(!result.calls.some((call) => / (stop|start) /.test(call)));
    assert.equal(fs.readFileSync(path.join(root, 'backup', archiveName), 'utf8'), 'keep existing backup');
    assertClean(root, [archiveName]);
});

test('a concurrent backup lock prevents stopping or restarting containers', shellOptions, (t) => {
    const root = setup(t);
    fs.mkdirSync(path.join(root, 'backup/.coinage-data.lock'), { recursive: true });
    const result = backup(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Another backup may be running/);
    assert.ok(!result.calls.some((call) => / (stop|start) /.test(call)));
    assertClean(root, ['.coinage-data.lock']);
});

for (const failure of ['fail-zip', 'fail-stop', 'stay-running', 'fail-stopped-query', 'interrupt-zip']) {
    test(`${failure}: restarts services and removes incomplete archives and the lock`, shellOptions, (t) => {
        const root = setup(t);
        fs.writeFileSync(path.join(root, failure), '');
        const result = backup(root);
        assert.notEqual(result.status, 0, result.stderr);
        assertRestarted(result);
        assertClean(root);
        if (failure === 'stay-running' || failure === 'fail-stopped-query') assert.ok(!result.calls.some((call) => call.startsWith('zip ')));
    });
}

test('a concurrent file is preserved rather than overwritten when publishing the finished ZIP', shellOptions, (t) => {
    const root = setup(t);
    fs.writeFileSync(path.join(root, 'collide-zip'), '');
    const result = backup(root);
    assert.notEqual(result.status, 0);
    assertRestarted(result);
    assert.equal(fs.readFileSync(path.join(root, 'backup', archiveName), 'utf8'), 'keep concurrent backup');
    assertClean(root, [archiveName]);
});

test('restart failures are reported without deleting a completed archive', shellOptions, (t) => {
    const root = setup(t);
    fs.writeFileSync(path.join(root, 'fail-start'), '');
    const result = backup(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Could not restart all services/);
    assertClean(root, [archiveName]);
});

test('paused or restarting services are rejected before stopping anything', shellOptions, (t) => {
    const root = setup(t);
    fs.writeFileSync(path.join(root, 'unstable-services'), 'coinage-db\n');
    const result = backup(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Paused or restarting services/);
    assert.ok(!result.calls.some((call) => / (stop|start) /.test(call)));
    assertClean(root);
});

test('sudo backups are downloadable by the invoking user without changing source data ownership', shellOptions, (t) => {
    const root = setup(t);
    const result = backup(root, { env: { SUDO_UID: '1000', SUDO_GID: '1001' } });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
        result.calls.filter((call) => call.startsWith('chown ')),
        [`chown 1000:1001 ./backup ./backup/${archiveName}`],
    );
    assertClean(root, [archiveName]);
});

for (const missing of ['.env', 'compose.yaml', 'data']) {
    test(`missing ${missing} fails before touching Docker or creating a backup`, shellOptions, (t) => {
        const root = setup(t);
        fs.renameSync(path.join(root, missing), path.join(root, `${missing}.saved`));
        const result = backup(root);
        assert.equal(result.status, 1);
        assert.equal(result.calls.length, 0);
        assert.ok(!fs.existsSync(path.join(root, 'backup')));
    });
}

test('invalid Compose configuration fails before downtime or backup creation', shellOptions, (t) => {
    const root = setup(t);
    fs.writeFileSync(path.join(root, 'fail-config'), '');
    const result = backup(root);
    assert.equal(result.status, 1);
    assert.equal(result.calls.length, 1);
    assert.match(result.calls[0], / config --quiet$/);
    assert.ok(!fs.existsSync(path.join(root, 'backup')));
});
