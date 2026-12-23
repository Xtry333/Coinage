import { DataSource, QueryRunner } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';

import { ContractorDao } from '../../app/daos/contractor.dao';
import { Contractor } from '../../app/entities/Contractor.entity';
import { getPostgresConnectionOptions } from '../../app/postgres-connection-options';
import { ProtectTransferContractors1796428800000 } from './1796428800000-ProtectTransferContractors';

const integration = process.env['COINAGE_CONTRACTOR_DB_TEST'] === '1' ? describe : describe.skip;

integration('contractor usage on PostgreSQL', () => {
    let source: DataSource;
    let runner: QueryRunner;
    let dao: ContractorDao;
    const migration = new ProtectTransferContractors1796428800000();

    beforeAll(async () => {
        source = await new DataSource({
            type: 'postgres',
            ...getPostgresConnectionOptions(),
            entities: [Contractor],
            namingStrategy: new SnakeNamingStrategy(),
        }).initialize();
    });

    beforeEach(async () => {
        runner = source.createQueryRunner();
        await runner.startTransaction();
        const schema = `contractor_test_${process.pid}_${Date.now()}`;
        await runner.query(`CREATE SCHEMA "${schema}"`);
        await runner.query(`SET LOCAL search_path TO "${schema}"`);
        await runner.query(`
            CREATE TABLE contractor (id int PRIMARY KEY, name text, is_active boolean DEFAULT true, is_archived boolean DEFAULT false);
            CREATE TABLE transfer (id int PRIMARY KEY, contractor_id int,
                CONSTRAINT FK_transfer_contractor_id_REF_contractor_id FOREIGN KEY (contractor_id)
                    REFERENCES contractor(id) ON UPDATE CASCADE ON DELETE SET NULL);
            INSERT INTO contractor (id, name, is_archived) VALUES (1, 'Store', false), (2, 'Bakery', false), (3, 'Cafe', true);
            INSERT INTO transfer VALUES (1, 1), (2, 1), (3, 3), (4, NULL);
        `);
        await migration.up(runner);
        dao = new ContractorDao(runner.manager.getRepository(Contractor));
    });

    afterEach(async () => {
        if (runner?.isTransactionActive) await runner.rollbackTransaction();
        await runner?.release();
    });

    afterAll(async () => {
        if (source?.isInitialized) await source.destroy();
    });

    it('counts unused, archived and assigned contractors and deletes only unused ones', async () => {
        expect(await dao.getUsage()).toEqual([
            { id: 2, name: 'Bakery', isArchived: false, transferCount: 0 },
            { id: 3, name: 'Cafe', isArchived: true, transferCount: 1 },
            { id: 1, name: 'Store', isArchived: false, transferCount: 2 },
        ]);
        expect((await dao.deleteIfUnused(2)).affected).toBe(1);
        expect((await dao.deleteIfUnused(1)).affected).toBe(0);
        expect((await dao.deleteIfUnused(3)).affected).toBe(0);
        expect(await dao.getUsage()).toHaveLength(2);
    });

    it('blocks direct deletes even after a stale zero count', async () => {
        expect((await dao.getUsage())[0].transferCount).toBe(0);
        await runner.query('UPDATE transfer SET contractor_id = 2 WHERE id = 4');
        expect((await dao.deleteIfUnused(2)).affected).toBe(0);
        await expect(runner.query('DELETE FROM contractor WHERE id = 2')).rejects.toMatchObject({
            code: expect.stringMatching(/^(23001|23503)$/),
            constraint: 'fk_transfer_contractor_id_ref_contractor_id',
        });
    });

    it('restores the original foreign key on rollback', async () => {
        await migration.down(runner);
        await runner.query('DELETE FROM contractor WHERE id = 3');
        expect(await runner.query('SELECT contractor_id FROM transfer WHERE id = 3')).toEqual([{ contractor_id: null }]);
    });
});
