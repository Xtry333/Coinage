import { DataSource, QueryRunner } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';

import { TransferItemDao } from '../../app/daos/transferItem.dao';
import entities from '../../app/entities/_index';
import { TransferItem } from '../../app/entities/TransferItem.entity';
import { ItemsWithPackaging } from '../../app/entities/views/ItemsWithPackaging.view';
import { getPostgresConnectionOptions } from '../../app/postgres-connection-options';
import { ItemPackagingService } from '../../app/services/item-packaging.service';
import { TransferItemsService } from '../../app/services/transfer-items.service';
import { AddItemPackaging1795176000000 } from './1795176000000-AddItemPackaging';
import { AddPackagingComposition1795176001000 } from './1795176001000-AddPackagingComposition';
import { AddOptionalPackagingMeasurements1795900000000 } from './1795900000000-AddOptionalPackagingMeasurements';
import { RetireLegacySizing1795996801000 } from './1795996801000-RetireLegacySizing';
import { RetireLegacyContainers1796083200000 } from './1796083200000-RetireLegacyContainers';
import { AddVariablePackagingQuantity1796083201000 } from './1796083201000-AddVariablePackagingQuantity';
import { AddLinkedItemRules1796256000000 } from './1796256000000-AddLinkedItemRules';

const integration = process.env['COINAGE_PACKAGING_DB_TEST'] === '1' ? describe : describe.skip;

integration('final legacy container retirement on PostgreSQL', () => {
    let source: DataSource;
    let runner: QueryRunner;
    const retiredRelations = ['container', 'item_packaging', 'legacy_container_sizes', 'legacy_item_sizes', 'item_packaging_contents', 'items_with_containers'];

    beforeAll(async () => {
        source = new DataSource({
            type: 'postgres',
            ...getPostgresConnectionOptions(),
            synchronize: false,
            entities,
            namingStrategy: new SnakeNamingStrategy(),
        });
        await source.initialize();
        runner = source.createQueryRunner();
        await runner.connect();
        await runner.startTransaction();
        const schema = `coinage_container_retirement_test_${process.pid}_${Date.now()}`;
        await runner.query(`CREATE SCHEMA "${schema}"`);
        await runner.query(`SET LOCAL search_path TO "${schema}"`);
        await runner.query(`
            CREATE TABLE item (
                id SERIAL PRIMARY KEY, brand VARCHAR(50), name VARCHAR(50), description TEXT, category_id INT,
                kind_code VARCHAR(32) DEFAULT 'PRODUCT', is_archived BOOLEAN NOT NULL DEFAULT FALSE,
                container_size DOUBLE PRECISION, container_size_unit VARCHAR(16),
                created_date TIMESTAMP DEFAULT NOW(), edited_date TIMESTAMP DEFAULT NOW()
            );
            CREATE TABLE container (
                id SERIAL PRIMARY KEY, name VARCHAR(64), weight DOUBLE PRECISION, weight_unit VARCHAR(8),
                volume DOUBLE PRECISION, volume_unit VARCHAR(8), item_count INT
            );
            CREATE TABLE transfer (id SERIAL PRIMARY KEY, date TIMESTAMP);
            CREATE TABLE transfer_item (
                id SERIAL PRIMARY KEY, item_id INT NOT NULL REFERENCES item(id),
                container_id INT REFERENCES container(id), transfer_id INT REFERENCES transfer(id),
                quantity DOUBLE PRECISION NOT NULL DEFAULT 1, unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
                total_set_price NUMERIC(12,2) NOT NULL DEFAULT 0, total_set_discount NUMERIC(12,2) NOT NULL DEFAULT 0
            );
            CREATE TABLE tag (id SERIAL PRIMARY KEY, name VARCHAR(64), color VARCHAR(7));
            CREATE TABLE item_tag (item_id INT, tag_id INT);
            CREATE TABLE receipt (id SERIAL PRIMARY KEY, ai_extracted_data JSONB, raw_ai_response TEXT);
            CREATE TABLE currency (symbol VARCHAR(16) PRIMARY KEY);
            CREATE TABLE typeorm_metadata (type TEXT, schema TEXT, name TEXT, value TEXT);
            INSERT INTO typeorm_metadata (type, schema, name) VALUES
                ('VIEW', CURRENT_SCHEMA(), 'items_with_containers'),
                ('VIEW', CURRENT_SCHEMA(), 'item_packaging_contents'),
                ('VIEW', CURRENT_SCHEMA(), 'product_packaging_contents'),
                ('VIEW', 'unrelated_schema', 'items_with_containers');
            INSERT INTO item (id, name, container_size, container_size_unit) VALUES (1, 'Milk', 500, 'ml'), (2, 'Tiles', NULL, NULL);
            INSERT INTO container (id, name, volume, volume_unit, item_count) VALUES (7, 'Bottle', 0.5, 'l', 1), (8, 'Unused', NULL, NULL, NULL);
            INSERT INTO transfer (id, date) VALUES (1, '2026-11-01');
            INSERT INTO transfer_item (item_id, container_id, transfer_id, quantity, unit_price, total_set_price, total_set_discount)
                VALUES (1, 7, 1, 2, 3.50, 7, 1);
        `);
        await new AddItemPackaging1795176000000().up(runner);
        await new AddPackagingComposition1795176001000().up(runner);
        await runner.query(`
            UPDATE item_packaging SET is_archived = TRUE, is_preferred = FALSE, barcode = 'historical-barcode';
            INSERT INTO item_packaging (id, item_id, name, contained_packaging_id, contained_count)
                VALUES (20, 1, 'Box', 1, 12), (30, 1, 'Pallet', 20, 10);
        `);
        await new AddOptionalPackagingMeasurements1795900000000().up(runner);
        // Modern packages have no counterpart in the old snapshot, and may declare new kinds.
        await runner.query(`
            INSERT INTO product_packaging (id, item_id, name, barcode, is_preferred)
                VALUES (40, 2, 'Tile box', 'tiles', TRUE), (50, 1, 'Unknown contents', NULL, FALSE);
            INSERT INTO packaging_measurement (packaging_id, kind, value, unit)
                VALUES (40, 'coverage', 1.44, 'm2'), (40, 'count', 8, 'pcs');
            SELECT SETVAL(PG_GET_SERIAL_SEQUENCE('product_packaging', 'id'), 50);
            INSERT INTO transfer_item (item_id, container_id, packaging_id, transfer_id, quantity, unit_price, total_set_price, total_set_discount)
                VALUES (1, 7, 1, 1, 3, 3.50, 10.50, 2), (1, 7, 30, 1, 1, 420, 420, 20),
                    (2, NULL, 40, 1, 2, 72, 144, 5), (1, NULL, 50, 1, 1, 5, 5, 0),
                    (1, NULL, NULL, 1, 0.5, -2, -1, 0);
        `);
        await new RetireLegacySizing1795996801000().up(runner);
        await new AddLinkedItemRules1796256000000().up(runner);
    });

    beforeEach(async () => {
        await runner.query('SAVEPOINT container_retirement_test');
    });

    afterEach(async () => {
        await runner.query('ROLLBACK TO SAVEPOINT container_retirement_test');
        await runner.query('RELEASE SAVEPOINT container_retirement_test');
    });

    afterAll(async () => {
        if (runner?.isTransactionActive) await runner.rollbackTransaction();
        if (runner) await runner.release();
        if (source?.isInitialized) await source.destroy();
    });

    async function activeData() {
        return {
            items: await runner.query('SELECT * FROM item ORDER BY id'),
            transfers: await runner.query('SELECT * FROM transfer ORDER BY id'),
            packages: await runner.query("SELECT TO_JSONB(p) - 'container_id' AS data FROM product_packaging p ORDER BY id"),
            purchases: await runner.query("SELECT TO_JSONB(ti) - 'container_id' AS data FROM transfer_item ti ORDER BY id"),
            measurements: await runner.query('SELECT * FROM packaging_measurement ORDER BY packaging_id, kind'),
            totals: await runner.query('SELECT * FROM product_packaging_contents ORDER BY id'),
        };
    }

    it('drops only retired storage, columns, views and helper while preserving all current data and sequence state', async () => {
        const before = await activeData();
        const sequence = await runner.query('SELECT last_value, is_called FROM product_packaging_id_seq');
        await new RetireLegacyContainers1796083200000().up(runner);
        expect(await activeData()).toEqual(before);
        expect(await runner.query('SELECT last_value, is_called FROM product_packaging_id_seq')).toEqual(sequence);
        for (const name of retiredRelations) {
            expect(await runner.query('SELECT TO_REGCLASS($1) AS relation', [name])).toEqual([{ relation: null }]);
        }
        expect(await runner.query("SELECT TO_REGPROCEDURE('item_packaging_prevent_cycles()') AS helper")).toEqual([{ helper: null }]);
        expect(
            await runner.query(`
            SELECT column_name FROM information_schema.columns WHERE table_schema = CURRENT_SCHEMA()
                AND table_name IN ('transfer_item', 'product_packaging') AND column_name = 'container_id'
        `),
        ).toEqual([]);
        expect(await runner.query("SELECT TO_REGPROCEDURE('product_packaging_prevent_cycles()') IS NOT NULL AS present")).toEqual([{ present: true }]);
        expect(await runner.query('SELECT name FROM typeorm_metadata WHERE schema = CURRENT_SCHEMA()')).toEqual([{ name: 'product_packaging_contents' }]);
        expect(await runner.query("SELECT name FROM typeorm_metadata WHERE schema = 'unrelated_schema'")).toEqual([{ name: 'items_with_containers' }]);
    });

    it('supports real packaging readers, creation, corrections and purchase edits with no container table', async () => {
        await new RetireLegacyContainers1796083200000().up(runner);
        await new AddVariablePackagingQuantity1796083201000().up(runner);
        const isolated = {
            getRepository: runner.manager.getRepository.bind(runner.manager),
            transaction: runner.manager.transaction.bind(runner.manager),
        } as unknown as DataSource;
        const packaging = new ItemPackagingService(isolated);
        const dao = new TransferItemDao(runner.manager.getRepository(TransferItem));
        const transfers = new TransferItemsService(dao, packaging);
        const options = await runner.manager.getRepository(ItemsWithPackaging).find();
        expect(options.find((entry) => entry.packagingId === 40)).toMatchObject({ packagingName: 'Tile box' });
        expect(options.some((entry) => entry.packagingId === 1)).toBe(false); // Archived version is not a new-purchase option.
        expect((await dao.getById(1)).packaging).toMatchObject({ id: 1, name: 'Bottle', isArchived: true });
        const created = await packaging.save(1, { name: 'New bottle', measurements: [{ kind: 'volume', value: 750, unit: 'ml' }] });
        expect(created.id).toBeGreaterThan(50);
        const purchase = await dao.getById(1);
        purchase.packagingId = created.id;
        await transfers.save(purchase);
        expect(await dao.getById(1)).toMatchObject({ packagingId: created.id, quantity: 2, unitPrice: 3.5, totalSetPrice: 7, totalSetDiscount: 1 });
        purchase.packagingId = null;
        await transfers.save(purchase);
        expect(await dao.getById(1)).toMatchObject({ packagingId: null, packaging: null });
        await packaging.save(
            1,
            {
                name: 'Corrected historical bottle',
                measurements: [{ kind: 'volume', value: 600, unit: 'ml' }],
                correctExistingPackaging: true,
                acknowledgeHistoricalImpact: true,
            },
            1,
        );
        const listed = await packaging.list(1);
        expect(listed.find((entry) => entry.id === 1)).toMatchObject({ isArchived: true, isPreferred: false });
        expect(listed.find((entry) => entry.id === 30)?.volume).toBe(72000);
        expect((await packaging.list(2)).find((entry) => entry.id === 40)?.measurements).toContainEqual({ kind: 'coverage', value: 1.44, unit: 'm2' });
        expect(listed.find((entry) => entry.id === 50)?.measurements).toEqual([]);
    });

    it('marks direct purchases and contained packages as in use, including archived versions', async () => {
        await new RetireLegacyContainers1796083200000().up(runner);
        await new AddVariablePackagingQuantity1796083201000().up(runner);
        const packaging = new ItemPackagingService({
            getRepository: runner.manager.getRepository.bind(runner.manager),
            transaction: runner.manager.transaction.bind(runner.manager),
        } as unknown as DataSource);
        const unused = await packaging.save(1, { name: 'Unused bottle', measurements: [] });
        const listed = await packaging.list(1);
        expect(listed.find((entry) => entry.id === unused.id)?.canDelete).toBe(true);
        for (const id of [1, 20, 30, 50]) {
            expect(listed.find((entry) => entry.id === id)?.canDelete).toBe(false);
            await expect(packaging.delete(1, id)).rejects.toMatchObject({ status: 409 });
        }
    });

    it.each([false, true])('deletes only an unused package and its measurements (archived: %s)', async (archived) => {
        await new RetireLegacyContainers1796083200000().up(runner);
        await new AddVariablePackagingQuantity1796083201000().up(runner);
        const packaging = new ItemPackagingService({
            getRepository: runner.manager.getRepository.bind(runner.manager),
            transaction: runner.manager.transaction.bind(runner.manager),
        } as unknown as DataSource);
        const unused = await packaging.save(1, { name: 'Unused bottle', measurements: [{ kind: 'volume', value: 750, unit: 'ml' }] });
        if (archived) await packaging.setState(1, unused.id, 'archive');
        const purchases = await runner.query('SELECT * FROM transfer_item ORDER BY id');
        const remaining = await runner.query('SELECT * FROM product_packaging WHERE id <> $1 ORDER BY id', [unused.id]);
        await expect(packaging.delete(2, unused.id)).rejects.toMatchObject({ status: 404 });
        await runner.query("UPDATE item SET edited_date = '2000-01-01' WHERE id = 1");

        await packaging.delete(1, unused.id);

        expect(await runner.query('SELECT * FROM product_packaging WHERE id = $1', [unused.id])).toEqual([]);
        expect(await runner.query('SELECT * FROM packaging_measurement WHERE packaging_id = $1', [unused.id])).toEqual([]);
        expect(await runner.query('SELECT * FROM product_packaging ORDER BY id')).toEqual(remaining);
        expect(await runner.query('SELECT * FROM transfer_item ORDER BY id')).toEqual(purchases);
        expect(await runner.query("SELECT edited_date > '2000-01-01' AS updated FROM item WHERE id = 1")).toEqual([{ updated: true }]);
    });

    it('keeps an unused inner package until its containing package is deleted', async () => {
        await new RetireLegacyContainers1796083200000().up(runner);
        await new AddVariablePackagingQuantity1796083201000().up(runner);
        const packaging = new ItemPackagingService({
            getRepository: runner.manager.getRepository.bind(runner.manager),
            transaction: runner.manager.transaction.bind(runner.manager),
        } as unknown as DataSource);
        const inner = await packaging.save(1, { name: 'Inner', measurements: [] });
        const outer = await packaging.save(1, { name: 'Outer', containedPackagingId: inner.id, containedCount: 2, measurements: [] });
        await packaging.setState(1, outer.id, 'archive');
        expect((await packaging.list(1)).find((entry) => entry.id === inner.id)?.canDelete).toBe(false);
        await expect(packaging.delete(1, inner.id)).rejects.toMatchObject({ status: 409 });
        await packaging.delete(1, outer.id);
        expect((await packaging.list(1)).find((entry) => entry.id === inner.id)?.canDelete).toBe(true);
        await packaging.delete(1, inner.id);
        expect(await runner.query('SELECT id FROM product_packaging WHERE id IN ($1, $2)', [inner.id, outer.id])).toEqual([]);
    });

    it('rejects deletion if a transfer starts referencing a previously unused package', async () => {
        await new RetireLegacyContainers1796083200000().up(runner);
        await new AddVariablePackagingQuantity1796083201000().up(runner);
        const packaging = new ItemPackagingService({
            getRepository: runner.manager.getRepository.bind(runner.manager),
            transaction: runner.manager.transaction.bind(runner.manager),
        } as unknown as DataSource);
        const unused = await packaging.save(1, { name: 'New package', measurements: [] });
        expect((await packaging.list(1)).find((entry) => entry.id === unused.id)?.canDelete).toBe(true);
        await runner.query('INSERT INTO transfer_item (item_id, packaging_id, transfer_id) VALUES (1, $1, 1)', [unused.id]);

        await expect(packaging.delete(1, unused.id)).rejects.toMatchObject({ status: 409 });

        expect((await packaging.list(1)).find((entry) => entry.id === unused.id)?.canDelete).toBe(false);
        expect(await runner.query('SELECT packaging_id FROM transfer_item WHERE packaging_id = $1', [unused.id])).toEqual([{ packaging_id: unused.id }]);
    });

    it('preserves fixed purchases and supports variable units, precise prices and history-safe replacements', async () => {
        await new RetireLegacyContainers1796083200000().up(runner);
        const purchasesBefore = await runner.query(
            'SELECT id, quantity, unit_price::float8 AS price, total_set_price::float8 AS total FROM transfer_item ORDER BY id',
        );
        await new AddVariablePackagingQuantity1796083201000().up(runner);
        expect(await runner.query('SELECT id, quantity, unit_price::float8 AS price, total_set_price::float8 AS total FROM transfer_item ORDER BY id')).toEqual(
            purchasesBefore,
        );
        const isolated = {
            getRepository: runner.manager.getRepository.bind(runner.manager),
            transaction: runner.manager.transaction.bind(runner.manager),
        } as unknown as DataSource;
        const packaging = new ItemPackagingService(isolated);
        const dao = new TransferItemDao(runner.manager.getRepository(TransferItem));
        const transfers = new TransferItemsService(dao, packaging);
        const grams = await packaging.save(1, { name: 'Loose', quantityUnit: ' G ', measurements: [] });
        expect(grams).toMatchObject({ quantityUnit: 'g', measurements: [], weight: null, itemCount: null });
        const purchase = await transfers.save(
            Object.assign(new TransferItem(), {
                itemId: 1,
                transferId: 1,
                packagingId: grams.id,
                quantity: 420,
                unitPrice: 0.018,
                totalSetPrice: 7.56,
                totalSetDiscount: 0,
            }),
        );
        expect(await dao.getById(purchase.id)).toMatchObject({ quantity: 420, unitPrice: 0.018, totalSetPrice: 7.56, packaging: { quantityUnit: 'g' } });
        const current = await packaging.save(1, { name: 'Loose kg', quantityUnit: 'kg', measurements: [] }, grams.id);
        expect(current.id).not.toBe(grams.id);
        expect((await dao.getById(purchase.id)).packaging).toMatchObject({ id: grams.id, quantityUnit: 'g', isArchived: true });
        const options = await runner.manager.getRepository(ItemsWithPackaging).find();
        expect(options.find((entry) => entry.packagingId === current.id)?.quantityUnit).toBe('kg');
        expect(options.some((entry) => entry.packagingId === grams.id)).toBe(false);
        await expect(
            packaging.save(
                1,
                {
                    name: 'Changed basis',
                    quantityUnit: 'kg',
                    measurements: [],
                    correctExistingPackaging: true,
                    acknowledgeHistoricalImpact: true,
                },
                grams.id,
            ),
        ).rejects.toThrow('replacement');
        await expect(packaging.save(1, { name: 'Invalid box', containedPackagingId: current.id, containedCount: 2 })).rejects.toThrow('cannot be contained');
        for (const sql of [
            `INSERT INTO product_packaging (item_id, name, quantity_unit) VALUES (1, 'Invalid', 'stone')`,
            `INSERT INTO packaging_measurement (packaging_id, kind, value, unit) VALUES (${current.id}, 'mass', 500, 'g')`,
            `INSERT INTO product_packaging (item_id, name, contained_packaging_id, contained_count) VALUES (1, 'Invalid', ${current.id}, 2)`,
            `UPDATE product_packaging SET quantity_unit = 'kg' WHERE id = ${grams.id}`,
            `UPDATE product_packaging SET quantity_unit = 'kg' WHERE id = 1`,
        ]) {
            await runner.query('SAVEPOINT invalid_variable_quantity');
            await expect(runner.query(sql)).rejects.toThrow();
            await runner.query('ROLLBACK TO SAVEPOINT invalid_variable_quantity');
            await runner.query('RELEASE SAVEPOINT invalid_variable_quantity');
        }
    });

    it.each([
        ['a container-only purchase', 'UPDATE transfer_item SET packaging_id = NULL WHERE id = 1', 'legacy purchase'],
        [
            'an original package missing from the new model',
            "INSERT INTO item_packaging (id, item_id, name) VALUES (999, 1, 'Not migrated')",
            'not been migrated',
        ],
        ['an unexpected view dependency', 'CREATE VIEW external_container_usage AS SELECT * FROM container', 'depend'],
        ['an unexpected FK dependency', 'CREATE TABLE external_container_usage (id INT REFERENCES container(id))', 'depend'],
    ])('aborts transactionally for %s without deleting snapshots or rewriting purchases', async (_name, setup, message) => {
        await runner.query(setup);
        const before = await activeData();
        await runner.query('SAVEPOINT failed_retirement');
        await expect(new RetireLegacyContainers1796083200000().up(runner)).rejects.toThrow(message);
        await runner.query('ROLLBACK TO SAVEPOINT failed_retirement');
        await runner.query('RELEASE SAVEPOINT failed_retirement');
        expect(await activeData()).toEqual(before);
        for (const name of retiredRelations) {
            expect(await runner.query('SELECT TO_REGCLASS($1) IS NOT NULL AS present', [name])).toEqual([{ present: true }]);
        }
    });

    it('upgrades persisted AI suggestions without changing extraction, item identity, price or quantity', async () => {
        const suggestion = { id: 7, packagingId: 20, name: 'Box', volume: 6, volumeUnit: 'l', lastUnitPrice: 42 };
        const invalid = { ...suggestion, packagingId: 999 };
        const item = {
            itemId: 1,
            name: 'Milk',
            price: 42,
            quantity: 2,
            suggestedContainer: suggestion,
            historicalContainers: [suggestion, invalid],
            containerConfidence: 'price-match',
            needsContainerConfirmation: true,
        };
        const raw = { items: [{ name: 'Milk', price: 42, quantity: 2 }], rawText: 'original extraction' };
        await runner.query('INSERT INTO receipt (ai_extracted_data, raw_ai_response) VALUES ($1, $2)', [
            { raw, normalized: { amount: 84, items: [item, { ...item, suggestedContainer: invalid, needsContainerConfirmation: false }] } },
            'untouched',
        ]);
        await new RetireLegacyContainers1796083200000().up(runner);
        const [receipt] = await runner.query('SELECT * FROM receipt');
        expect(receipt.raw_ai_response).toBe('untouched');
        expect(receipt.ai_extracted_data.raw).toEqual(raw);
        expect(receipt.ai_extracted_data.normalized.amount).toBe(84);
        const [upgraded, unresolved] = receipt.ai_extracted_data.normalized.items;
        expect(upgraded).toMatchObject({
            itemId: 1,
            name: 'Milk',
            price: 42,
            quantity: 2,
            packagingConfidence: 'price-match',
            needsPackagingConfirmation: true,
        });
        expect(upgraded.suggestedPackaging).toMatchObject({ packagingId: 20, name: 'Box', lastUnitPrice: 42 });
        expect(upgraded.availablePackaging).toHaveLength(1);
        expect(upgraded).not.toHaveProperty('suggestedContainer');
        expect(upgraded.suggestedPackaging).not.toHaveProperty('id');
        expect(unresolved).toMatchObject({ suggestedPackaging: null, packagingConfidence: 'none', needsPackagingConfirmation: true });
    });
});
