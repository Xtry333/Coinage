import { DataSource, QueryRunner } from 'typeorm';

import { getPostgresConnectionOptions } from '../../app/postgres-connection-options';
import { AddTransferAndItemDescriptions1796169600000 } from './1796169600000-AddTransferAndItemDescriptions';

// Opt in with COINAGE_DESCRIPTIONS_DB_TEST=1. All changes use a disposable, rolled-back schema.
const integration = process.env['COINAGE_DESCRIPTIONS_DB_TEST'] === '1' ? describe : describe.skip;

integration('transfer names and optional descriptions on PostgreSQL', () => {
    let source: DataSource;
    let runner: QueryRunner;
    const migration = new AddTransferAndItemDescriptions1796169600000();

    beforeAll(async () => {
        source = new DataSource({ type: 'postgres', ...getPostgresConnectionOptions(), synchronize: false });
        await source.initialize();
    });

    beforeEach(async () => {
        runner = source.createQueryRunner();
        await runner.connect();
        await runner.startTransaction();
        const schema = `coinage_descriptions_test_${process.pid}_${Date.now()}`;
        await runner.query(`CREATE SCHEMA "${schema}"`);
        await runner.query(`SET LOCAL search_path TO "${schema}"`);
        await runner.query(`
            CREATE TABLE transfer (id SERIAL PRIMARY KEY, description TEXT NOT NULL);
            CREATE TABLE item (id SERIAL PRIMARY KEY, name VARCHAR(50) NOT NULL);
            INSERT INTO transfer (description) VALUES ('Shopping'), ('Paliwo 6,50 PLN/L Station');
            INSERT INTO item (name) VALUES ('Milk');
        `);
        await migration.up(runner);
    });

    afterEach(async () => {
        if (runner?.isTransactionActive) await runner.rollbackTransaction();
        if (runner) await runner.release();
    });

    afterAll(async () => {
        if (source?.isInitialized) await source.destroy();
    });

    it('preserves existing names and leaves existing descriptions null', async () => {
        expect(await runner.query('SELECT name, description FROM transfer ORDER BY id')).toEqual([
            { name: 'Shopping', description: null },
            { name: 'Paliwo 6,50 PLN/L Station', description: null },
        ]);
        expect(await runner.query('SELECT name, description FROM item')).toEqual([{ name: 'Milk', description: null }]);
    });

    it('defaults descriptions to null for new rows', async () => {
        for (const table of ['transfer', 'item']) {
            expect(await runner.query(`INSERT INTO ${table} (name) VALUES ('New entry') RETURNING description`)).toEqual([{ description: null }]);
        }
    });

    it('stores long multiline descriptions independently of names and allows clearing them', async () => {
        const description = `First line.\nZażółć gęślą jaźń.\n${'Long notes. '.repeat(100)}`;
        for (const table of ['transfer', 'item']) {
            await runner.query(`UPDATE ${table} SET description = $1 WHERE id = 1`, [description]);
            expect(await runner.query(`SELECT name, description FROM ${table} WHERE id = 1`)).toEqual([
                { name: table === 'transfer' ? 'Shopping' : 'Milk', description },
            ]);
            await runner.query(`UPDATE ${table} SET description = NULL WHERE id = 1`);
            expect(await runner.query(`SELECT description FROM ${table} WHERE id = 1`)).toEqual([{ description: null }]);
        }
    });

    it('restores the legacy name column on downgrade', async () => {
        await migration.down(runner);
        expect(await runner.query('SELECT description FROM transfer ORDER BY id')).toEqual([
            { description: 'Shopping' },
            { description: 'Paliwo 6,50 PLN/L Station' },
        ]);
        expect(await runner.query('SELECT name FROM item')).toEqual([{ name: 'Milk' }]);
    });
});
