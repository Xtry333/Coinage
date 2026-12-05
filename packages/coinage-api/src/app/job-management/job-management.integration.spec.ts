import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { DataSource } from 'typeorm';

import { ManagedJobs1796428800000 } from '../../database/migrations/1796428800000-ManagedJobs';
import entities from '../entities/_index';
import { getPostgresConnectionOptions } from '../postgres-connection-options';
import { ReceiptJobHandler } from '../receipt-processing/receipt-job.handler';
import { ReceiptJobs } from '../receipt-processing/receipt-jobs.service';
import { CustomNamingStrategy } from '../typeorm.config';
import { JobExecutor } from './job-executor.service';
import { JobStore } from './job-store.service';
import { JobContext, JobFailure, JobHandler } from './job.types';

const integration = process.env['COINAGE_JOBS_DB_TEST'] === '1' ? describe : describe.skip;

integration('managed jobs on PostgreSQL', () => {
    const schema = `job_test_${randomUUID().replaceAll('-', '')}`;
    const user = { id: 21, name: 'initiator' },
        admin = { id: 22, name: 'operator' },
        other = { id: 23, name: 'other' };
    const originalEnv = process.env;
    let db: DataSource, store: JobStore, receipts: ReceiptJobs;
    let workers: JobExecutor[];
    let execute: jest.MockedFunction<JobHandler['execute']>;
    const start = (validateTarget: JobHandler['validateTarget'] = async () => undefined) => {
        const worker = new JobExecutor(store);
        worker.register('RECEIPT_PROCESSING', { execute, validateTarget });
        workers.push(worker);
        worker.onApplicationBootstrap();
    };
    async function wait(id: string, status: string) {
        for (let n = 0; n < 200; n++) {
            if ((await store.find(id))?.status === status) return;
            await delay(15);
        }
        throw new Error(`Expected ${status}; found ${(await store.find(id))?.status}`);
    }

    beforeAll(async () => {
        process.env = {
            ...originalEnv,
            JOBS_ADMIN_USER_ID: String(admin.id),
            JOBS_POLL_INTERVAL_MS: '100',
            JOBS_ENABLED: 'true',
            JOBS_HEARTBEAT_MS: '100',
            JOBS_LEASE_MS: '5000',
        };
        db = new DataSource({
            type: 'postgres',
            ...getPostgresConnectionOptions(),
            entities,
            namingStrategy: new CustomNamingStrategy(),
            extra: { options: `-c search_path=${schema}` },
        });
        await db.initialize();
        await db.query(`CREATE SCHEMA "${schema}"`);
        await db.query(`CREATE TABLE receipt (id serial PRIMARY KEY,description text,date date,amount numeric DEFAULT 0,contractor_id int,
            confirmed_transfer_ids int[],image_path text,image_hash text,processing_status text,ai_extracted_data jsonb,raw_ai_response text);
            INSERT INTO receipt (processing_status) VALUES ('PROCESSING'),('EXTRACTED')`);
        const runner = db.createQueryRunner();
        try {
            await new ManagedJobs1796428800000().up(runner);
        } finally {
            await runner.release();
        }
        expect(await db.query('SELECT status FROM job ORDER BY target_id')).toEqual([{ status: 'INTERRUPTED' }, { status: 'BLOCKED' }]);
        store = new JobStore(db);
        receipts = new ReceiptJobs(store);
    });
    beforeEach(async () => {
        workers = [];
        execute = jest.fn<ReturnType<JobHandler['execute']>, Parameters<JobHandler['execute']>>().mockResolvedValue(async () => undefined);
        await db.query(`TRUNCATE receipt, job, job_attempt; DELETE FROM job_queue WHERE scope<>'installation';
            UPDATE job_queue SET paused=false; INSERT INTO receipt(id,processing_status) VALUES (10,'NONE'),(11,'NONE')`);
    });
    afterEach(async () => {
        await Promise.all(workers.map((w) => w.onModuleDestroy()));
    });
    afterAll(async () => {
        if (db?.isInitialized) {
            await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
            await db.destroy();
        }
        process.env = originalEnv;
    });
    const upload = async (id = 10) => {
        await receipts.upload(id, user, `hash-${id}`, 'test.jpg');
        return (await db.query('SELECT ai_job_id AS id FROM receipt WHERE id=$1', [id]))[0].id as string;
    };

    it('serializes competing enqueues and claims; only the requester or operator sees the job', async () => {
        const ids = await Promise.all([upload(), upload()]);
        expect(ids[0]).toBe(ids[1]);
        await expect(store.details(ids[0], other)).rejects.toMatchObject({ status: 404 });
        await expect(store.cancel(other, ids[0])).rejects.toMatchObject({ status: 404 });
        await expect(store.cancelAll(user, true)).rejects.toMatchObject({ status: 403 });
        expect((await store.list(other, {})).jobs).toEqual([]);
        start();
        start();
        await wait(ids[0], 'SUCCEEDED');
        expect(execute).toHaveBeenCalledTimes(1);
        expect((await store.details(ids[0], admin)).attempts).toHaveLength(1);
        await expect(store.cancel(user, ids[0])).rejects.toMatchObject({ status: 409 });
    });

    it('keeps an emergency stop paused and never dispatches cancelled work on restart', async () => {
        await store.setPaused(admin, true);
        const first = await upload();
        start();
        await Promise.all([store.cancelAll(admin, true), upload(11)]);
        expect((await store.find(first))?.status).toBe('CANCELLED');
        expect(execute).not.toHaveBeenCalled();
        const retry = await receipts.retryJob(first, user, {});
        expect(retry.retryOfJobId).toBe(first);
        expect((await receipts.retryJob(first, user, {})).id).toBe(retry.id);
        await workers.pop()!.onModuleDestroy();
        start();
        expect((await store.queue(admin)).paused).toBe(true);
        await store.setPaused(admin, false);
        await wait(retry.id, 'SUCCEEDED');
        expect((await store.find(first))?.attempt_count).toBe(0);
    });

    it('aborts in-flight work, fences an uncooperative handler and pauses its provider', async () => {
        const entered = Promise.withResolvers<JobContext>();
        const release = Promise.withResolvers<void>();
        const write = jest.fn();
        execute.mockImplementationOnce(async (ctx) => {
            await ctx.admit();
            entered.resolve(ctx);
            await release.promise;
            return write;
        });
        const id = await upload();
        start();
        const ctx = await entered.promise;
        expect((await store.cancel(user, id)).status).toBe('CANCELLING');
        expect(ctx.signal.aborted).toBe(true);
        await expect(ctx.admit()).rejects.toThrow();
        await wait(id, 'CANCELLED');
        release.resolve();
        expect(write).not.toHaveBeenCalled();
        expect((await store.queue(admin)).blockedProviders).toContain(ctx.job.provider);
        expect((await store.details(id, user)).attempts[0]).toMatchObject({ calls: 1, reportedTokens: null, remoteStopStatus: 'UNCONFIRMED' });
    });

    it('enforces persisted call budgets and allows explicit continuation with a linked job', async () => {
        const id = await upload();
        await db.query(`UPDATE job SET config=jsonb_set(config,'{budget}','1') WHERE id=$1`, [id]);
        execute.mockImplementationOnce(async (ctx) => {
            await ctx.admit();
            await ctx.usage({ total: 14, input: 10, output: 4 });
            await ctx.admit();
            return async () => undefined;
        });
        start();
        await wait(id, 'BLOCKED');
        expect(await store.details(id, user)).toMatchObject({
            calls: 1,
            code: 'REQUEST_BUDGET_EXHAUSTED',
            attempts: [{ reportedTokens: 14, usageComplete: true }],
        });
        await expect(receipts.retryJob(id, user, {})).rejects.toMatchObject({ status: 400 });
        const next = await receipts.retryJob(id, user, { budget: 2 });
        await wait(next.id, 'SUCCEEDED');
        expect(next.budget).toBe(2);
    });

    it('recovers only expired leases and never silently replays the attempt', async () => {
        const lost = await upload(),
            live = await upload(11);
        await db.query(`UPDATE job SET status='RUNNING',lease_until=now()+ interval '1 minute'`);
        await db.query(`UPDATE job SET lease_until=now()-interval '1 second' WHERE id=$1`, [lost]);
        start();
        await wait(lost, 'INTERRUPTED');
        expect((await store.find(live))?.status).toBe('RUNNING');
        expect(execute).not.toHaveBeenCalled();
    });

    it('observes cancellation committed between claim and registration', async () => {
        const id = await upload();
        const locked = store.locked.bind(store);
        jest.spyOn(store, 'locked').mockImplementationOnce(async (operation) => {
            const claimed = await locked(operation);
            await store.cancel(user, id);
            return claimed;
        });
        start();
        await wait(id, 'CANCELLED');
        expect(execute).not.toHaveBeenCalled();
        expect((await store.details(id, user)).attempts[0].remoteStopStatus).toBe('NOT_STARTED');
    });

    it('times out active work without retry or result writes', async () => {
        const id = await upload();
        await db.query(`UPDATE job SET config=jsonb_set(config,'{deadlineMs}','300') WHERE id=$1`, [id]);
        execute.mockImplementationOnce(async (ctx) => {
            await ctx.admit();
            await new Promise<void>((resolve) => ctx.signal.addEventListener('abort', () => resolve(), { once: true }));
            ctx.signal.throwIfAborted();
            throw new Error('Expected abort');
        });
        start();
        await wait(id, 'TIMED_OUT');
        expect((await store.details(id, user)).attempts).toMatchObject([{ outcome: 'TIMED_OUT', calls: 1 }]);
    });

    it('rejects both late checkpoints and final writes after input replacement', async () => {
        const id = await upload(),
            entered = Promise.withResolvers<JobContext>(),
            release = Promise.withResolvers<void>();
        const write = jest.fn();
        execute.mockImplementationOnce(async (ctx) => {
            entered.resolve(ctx);
            await release.promise;
            return write;
        });
        start(ReceiptJobHandler.prototype.validateTarget);
        const ctx = await entered.promise;
        await expect(receipts.upload(10, user, 'other-hash', 'other.jpg')).rejects.toMatchObject({ status: 409 });
        await db.query("UPDATE receipt SET image_hash='new-revision' WHERE id=10");
        await expect(ctx.checkpoint(write)).rejects.toThrow('TARGET_CHANGED');
        release.resolve();
        await wait(id, 'INTERRUPTED');
        expect(write).not.toHaveBeenCalled();
    });

    it('scopes personal emergency stops to the caller, including future claims', async () => {
        const id = await upload();
        await receipts.upload(11, other, 'hash-11', 'test.jpg');
        const [untouched] = await db.query('SELECT id FROM job WHERE target_id=11');
        await store.cancelAll(user, true, true);
        const retry = await receipts.retryJob(id, user, {});
        start();
        await wait(untouched.id, 'SUCCEEDED');
        expect((await store.find(retry.id))?.status).toBe('QUEUED');
        expect((await store.queue(other)).userPaused).toBe(false);
    });

    it('honors provider cooldown and does not automatically retry the blocked attempt', async () => {
        const id = await upload();
        const queued = await upload(11);
        execute.mockRejectedValueOnce(new JobFailure('PROVIDER_LIMIT', 'BLOCKED', true, 60000));
        start();
        await wait(id, 'BLOCKED');
        await wait(queued, 'BLOCKED');
        const provider = (await store.find(id))!.provider;
        await expect(store.setPaused(admin, false, provider)).rejects.toMatchObject({ status: 409 });
        await db.query("UPDATE job_queue SET resume_after=now()-interval '1 second' WHERE scope=$1", [provider]);
        await store.setPaused(admin, false, provider);
        await wait(queued, 'SUCCEEDED');
        expect((await store.find(id))?.status).toBe('BLOCKED');
        expect(execute).toHaveBeenCalledTimes(2);
    });

    it('keeps waiting retries cancellable and times out an expired deadline without a new attempt', async () => {
        const id = await upload();
        const otherId = await upload(11);
        execute.mockRejectedValue(new JobFailure('PROVIDER_TRANSPORT', 'WAITING_RETRY', false, 60000));
        start();
        await wait(id, 'WAITING_RETRY');
        await wait(otherId, 'WAITING_RETRY');
        await store.cancel(user, id);
        await db.query("UPDATE job SET deadline_at=now()-interval '1 second' WHERE id=$1", [otherId]);
        await wait(otherId, 'TIMED_OUT');
        expect((await store.find(id))?.status).toBe('CANCELLED');
        expect(execute).toHaveBeenCalledTimes(2);
    });

    it('holds duplicate images for confirmation and deduplicates confirmation and retries', async () => {
        await upload();
        const duplicate = await receipts.upload(11, user, 'hash-10', 'copy.jpg');
        expect(duplicate).toMatchObject({ isDuplicate: true, duplicateOfReceiptId: 10, stored: true });
        expect(await receipts.upload(11, user, 'hash-10', 'second-copy.jpg')).toMatchObject({ isDuplicate: true, stored: false });
        const [first, repeated] = await Promise.all([receipts.enqueue(11, user, {}, undefined, true), receipts.enqueue(11, user, {}, undefined, true)]);
        expect(first.id).toBe(repeated.id);
        await store.cancel(user, first.id);
        const requestKey = randomUUID();
        const retry = await receipts.retryJob(first.id, user, { requestKey });
        expect((await receipts.retryJob(first.id, user, { requestKey })).id).toBe(retry.id);
    });
});
