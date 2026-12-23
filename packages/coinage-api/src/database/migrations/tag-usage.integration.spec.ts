import { DataSource, QueryRunner } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';

import { TagDao } from '../../app/daos/tag.dao';
import entities from '../../app/entities/_index';
import { Tag } from '../../app/entities/Tag.entity';
import { getPostgresConnectionOptions } from '../../app/postgres-connection-options';
import { ArchiveAndProtectTags1796515200000 } from './1796515200000-ArchiveAndProtectTags';

const integration = process.env['COINAGE_TAG_DB_TEST'] === '1' ? describe : describe.skip;

integration('tag usage and archive on PostgreSQL', () => {
    let source: DataSource;
    let runner: QueryRunner;
    let dao: TagDao;
    const migration = new ArchiveAndProtectTags1796515200000();

    beforeAll(async () => {
        source = await new DataSource({
            type: 'postgres',
            ...getPostgresConnectionOptions(),
            entities,
            namingStrategy: new SnakeNamingStrategy(),
        }).initialize();
    });

    beforeEach(async () => {
        runner = source.createQueryRunner();
        await runner.startTransaction();
        const schema = 'tag_test_' + process.pid + '_' + Date.now();
        await runner.query('CREATE SCHEMA "' + schema + '"');
        await runner.query('SET LOCAL search_path TO "' + schema + '"');
        await runner.query(`
            CREATE TABLE tag (id int PRIMARY KEY, name text, color text);
            CREATE TABLE item_tag (item_id int, tag_id int,
                CONSTRAINT fk_item_tag_tag_id_ref_tag_id FOREIGN KEY (tag_id) REFERENCES tag(id) ON DELETE CASCADE);
            CREATE TABLE transfer_tag (transfer_id int, tag_id int,
                CONSTRAINT fk_transfer_tag_tag_id_ref_tag_id FOREIGN KEY (tag_id) REFERENCES tag(id) ON DELETE CASCADE);
            CREATE TABLE transfer_item (transfer_id int, item_id int);
            INSERT INTO tag (id, name) VALUES (1, 'Food'), (2, 'Office'), (3, 'Travel'), (4, 'Unused');
            INSERT INTO item_tag VALUES (11, 1), (12, 1), (13, 2);
            INSERT INTO transfer_item VALUES (21, 11), (21, 12), (22, 12);
            INSERT INTO transfer_tag VALUES (21, 1), (23, 3);
        `);
        await migration.up(runner);
        dao = new TagDao(runner.manager.getRepository(Tag));
    });

    afterEach(async () => {
        if (runner?.isTransactionActive) await runner.rollbackTransaction();
        await runner?.release();
    });

    afterAll(async () => {
        if (source?.isInitialized) await source.destroy();
    });

    it('counts distinct direct and inherited transfers and deletes only unused tags', async () => {
        expect(await dao.getUsage()).toMatchObject([
            { id: 1, itemCount: 2, transferCount: 2 },
            { id: 2, itemCount: 1, transferCount: 0 },
            { id: 3, itemCount: 0, transferCount: 1 },
            { id: 4, itemCount: 0, transferCount: 0 },
        ]);
        for (const id of [1, 2, 3]) expect((await dao.deleteIfUnused(id)).affected).toBe(0);
        expect((await dao.deleteIfUnused(4)).affected).toBe(1);
    });

    it('retains archived assignments, prevents new ones and supports restoration', async () => {
        await dao.setArchived(1, true);
        expect(await dao.getAll()).toHaveLength(3);
        expect(await dao.getAll(true)).toHaveLength(4);
        expect((await dao.getUsage())[0]).toMatchObject({ isArchived: true, itemCount: 2, transferCount: 2 });
        expect((await dao.deleteIfUnused(1)).affected).toBe(0);
        await expect(dao.getByIds([1], { itemId: 11 })).resolves.toHaveLength(1);
        await expect(dao.getByIds([1], { transferId: 21 })).resolves.toHaveLength(1);
        await expect(dao.getByIds([1], { transferId: 22 })).rejects.toThrow('Restore');
        await expect(dao.getByIds([1])).rejects.toThrow('Restore');
        await dao.setArchived(1, false);
        await expect(dao.getByIds([1])).resolves.toHaveLength(1);
    });

    it.each(['item_tag', 'transfer_tag'])('blocks direct deletion after a new %s assignment', async (table) => {
        await runner.query('INSERT INTO ' + table + ' VALUES (30,4)');
        await expect(runner.query('DELETE FROM tag WHERE id = 4')).rejects.toMatchObject({
            code: expect.stringMatching(/^(23001|23503)$/),
            constraint: 'fk_' + table + '_tag_id_ref_tag_id',
        });
    });

    it('restores both prior foreign keys on rollback', async () => {
        await migration.down(runner);
        await runner.query('DELETE FROM tag');
        expect(await runner.query('SELECT * FROM item_tag')).toHaveLength(0);
        expect(await runner.query('SELECT * FROM transfer_tag')).toHaveLength(0);
    });
});
