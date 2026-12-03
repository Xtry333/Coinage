import { DataSource, QueryRunner } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';

import entities from '../../app/entities/_index';
import { getPostgresConnectionOptions } from '../../app/postgres-connection-options';
import { ItemPackagingService } from '../../app/services/item-packaging.service';
import { AddItemPackaging1795176000000 } from './1795176000000-AddItemPackaging';
import { AddPackagingComposition1795176001000 } from './1795176001000-AddPackagingComposition';
import { AddOptionalPackagingMeasurements1795900000000 } from './1795900000000-AddOptionalPackagingMeasurements';
import { AddLinkedItemRules1796256000000 } from './1796256000000-AddLinkedItemRules';

const integration = process.env['COINAGE_PACKAGING_DB_TEST'] === '1' ? describe : describe.skip;

integration('optional packaging measurement backfill on PostgreSQL', () => {
    let source: DataSource;
    let runner: QueryRunner;
    let legacyRows: unknown[];
    let purchases: unknown[];
    let previousTotals: unknown[];
    const purchaseValues = `
        SELECT id, item_id, container_id, transfer_id, packaging_id, quantity, unit_price, total_set_price, total_set_discount
        FROM transfer_item ORDER BY id`;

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
        const schema = `coinage_measurements_test_${process.pid}_${Date.now()}`;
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
            CREATE TABLE receipt (id SERIAL PRIMARY KEY);
            CREATE TABLE currency (symbol VARCHAR(16) PRIMARY KEY);
            CREATE TABLE transfer_item (
                id SERIAL PRIMARY KEY, item_id INT NOT NULL, container_id INT, transfer_id INT,
                quantity DOUBLE PRECISION NOT NULL DEFAULT 1, unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
                total_set_price NUMERIC(12,2) NOT NULL DEFAULT 0, total_set_discount NUMERIC(12,2) NOT NULL DEFAULT 0
            );
            CREATE TABLE tag (id SERIAL PRIMARY KEY, name VARCHAR(64), color VARCHAR(7));
            CREATE TABLE item_tag (item_id INT, tag_id INT);
            INSERT INTO item (id, name) VALUES (1, 'Litter'), (2, 'Tiles');
            INSERT INTO container (id, name, weight, weight_unit, volume, volume_unit, item_count)
                VALUES (7, 'Bag', 6, 'kg', 10, 'l', 1);
            INSERT INTO transfer (id, date) VALUES (1, '2026-11-01');
            INSERT INTO transfer_item (item_id, container_id, transfer_id, quantity, unit_price, total_set_price, total_set_discount)
                VALUES (1, 7, 1, 2, 20, 40, 3)
        `);
        await new AddItemPackaging1795176000000().up(runner);
        await new AddPackagingComposition1795176001000().up(runner);
        await runner.query(`
            UPDATE item_packaging SET name = 'Old bag', is_archived = TRUE, is_preferred = FALSE, barcode = 'old-barcode';
            INSERT INTO item_packaging (id, item_id, name, contained_packaging_id, contained_count, is_preferred)
                VALUES (20, 1, 'Box', 1, 3, TRUE);
            INSERT INTO item_packaging (id, item_id, name, contained_packaging_id, contained_count)
                VALUES (30, 1, 'Pallet', 20, 4);
            INSERT INTO item_packaging (id, item_id, name) VALUES (40, 2, 'Unmeasured box');
            INSERT INTO item_packaging (id, item_id, name, weight, weight_unit, volume, volume_unit)
                VALUES (50, 1, 'Another bag', 7, 'KG', 12, 'L');
            INSERT INTO transfer_item (item_id, packaging_id, transfer_id, quantity, unit_price, total_set_price)
                VALUES (1, 20, 1, 1, 60, 60)
        `);
        legacyRows = await runner.query('SELECT * FROM item_packaging ORDER BY id');
        purchases = await runner.query(purchaseValues);
        previousTotals = await runner.query(`
            SELECT id, weight, weight_unit, volume, volume_unit, item_count, nesting_depth, contained_name
            FROM item_packaging_contents WHERE id <> 50 ORDER BY id
        `);
        await new AddOptionalPackagingMeasurements1795900000000().up(runner);
        // This suite tests the older migration while using the current API reader.
        await runner.query('ALTER TABLE product_packaging ADD COLUMN quantity_unit VARCHAR(8)');
        await new AddLinkedItemRules1796256000000().up(runner);
    });

    afterAll(async () => {
        if (runner?.isTransactionActive) await runner.rollbackTransaction();
        if (runner) await runner.release();
        if (source?.isInitialized) await source.destroy();
    });

    function service(): ItemPackagingService {
        return new ItemPackagingService({
            getRepository: runner.manager.getRepository.bind(runner.manager),
            transaction: runner.manager.transaction.bind(runner.manager),
        } as unknown as DataSource);
    }

    async function rejected(sql: string, parameters: unknown[] = []): Promise<void> {
        await runner.query('SAVEPOINT measurement_guard');
        try {
            await expect(runner.query(sql, parameters)).rejects.toThrow();
        } finally {
            await runner.query('ROLLBACK TO SAVEPOINT measurement_guard');
            await runner.query('RELEASE SAVEPOINT measurement_guard');
        }
    }

    it('retains every deprecated row and every historical purchase exactly', async () => {
        expect(await runner.query('SELECT * FROM item_packaging ORDER BY id')).toEqual(legacyRows);
        expect(await runner.query(purchaseValues)).toEqual(purchases);
        expect(await runner.query('SELECT id FROM product_packaging ORDER BY id')).toEqual([{ id: 1 }, { id: 20 }, { id: 30 }, { id: 40 }, { id: 50 }]);
        expect(await runner.query("SELECT OBJ_DESCRIPTION('item_packaging'::regclass) AS description")).toEqual([
            { description: expect.stringContaining('DEPRECATED') },
        ]);
    });

    it('preserves archived identities, preference, barcodes, containment and historical totals', async () => {
        expect(
            await runner.query(`
            SELECT id, weight, weight_unit, volume, volume_unit, item_count, nesting_depth, contained_name
            FROM product_packaging_contents WHERE id <> 50 ORDER BY id
        `),
        ).toEqual(previousTotals);
        expect((await service().list(1)).find((entry) => entry.id === 1)).toMatchObject({
            name: 'Old bag',
            barcode: 'old-barcode',
            isArchived: true,
            isPreferred: false,
            measurements: [
                { kind: 'mass', value: 6, unit: 'kg' },
                { kind: 'volume', value: 10, unit: 'l' },
                { kind: 'count', value: 1, unit: 'pcs' },
            ],
        });
        expect((await service().list(1)).find((entry) => entry.id === 20)).toMatchObject({ isPreferred: true, containedPackagingId: 1, containedCount: 3 });
        expect((await service().list(1)).find((entry) => entry.id === 50)).toMatchObject({ weightUnit: 'kg', volumeUnit: 'l' });
    });

    it('backfills only stored leaf measurements and leaves unmeasured packages empty', async () => {
        expect(await runner.query('SELECT DISTINCT packaging_id FROM packaging_measurement ORDER BY packaging_id')).toEqual([
            { packaging_id: 1 },
            { packaging_id: 50 },
        ]);
        expect((await service().list(2)).find((entry) => entry.id === 40)?.measurements).toEqual([]);
    });

    it('stores coverage, energy and cubic metres and derives all measurements through nesting', async () => {
        const api = service();
        const tiles = await api.save(2, {
            name: 'Tile box',
            measurements: [
                { kind: 'coverage', value: 1.44, unit: 'm²' },
                { kind: 'count', value: 8, unit: 'ks' },
            ],
        });
        expect(tiles.id).toBeGreaterThan(50);
        const pallet = await api.save(2, { name: 'Pallet', containedPackagingId: tiles.id, containedCount: 10 });
        expect((await api.list(2)).find((entry) => entry.id === pallet.id)?.measurements).toEqual([
            { kind: 'count', value: 80, unit: 'pcs' },
            { kind: 'coverage', value: 14.4, unit: 'm2' },
        ]);
        expect((await api.save(2, { name: 'Energy unit', measurements: [{ kind: 'energy', value: 1, unit: 'kWh' }] })).measurements).toEqual([
            { kind: 'energy', value: 1, unit: 'kwh' },
        ]);
        expect((await api.save(2, { name: 'Water unit', measurements: [{ kind: 'volume', value: 1, unit: 'm³' }] })).measurements).toEqual([
            { kind: 'volume', value: 1, unit: 'm3' },
        ]);
        expect(await runner.query('SELECT * FROM item_packaging ORDER BY id')).toEqual(legacyRows);
        expect(await runner.query(purchaseValues)).toEqual(purchases);
    });

    it('keeps old versions and their containing packages unchanged when replacing a measured variant', async () => {
        const api = service();
        const tiles = await api.save(2, { name: 'Original box', measurements: [{ kind: 'coverage', value: 1.44, unit: 'm2' }] });
        const pallet = await api.save(2, { name: 'Original pallet', containedPackagingId: tiles.id, containedCount: 10 });
        const newer = await api.save(2, { name: 'New box', measurements: [{ kind: 'coverage', value: 2, unit: 'm2' }] }, tiles.id);
        expect(newer.id).not.toBe(tiles.id);
        expect((await api.list(2)).find((entry) => entry.id === tiles.id)).toMatchObject({ isArchived: true });
        expect((await api.list(2)).find((entry) => entry.id === pallet.id)?.measurements).toEqual([{ kind: 'coverage', value: 14.4, unit: 'm2' }]);
    });

    it('enforces kinds, compatible units, finite positive values, integer pieces and leaf-only storage in PostgreSQL', async () => {
        for (const [kind, value, unit] of [
            ['coverage', 1, 'kg'],
            ['unknown', 1, 'm'],
            ['energy', 0, 'kwh'],
            ['energy', 'NaN', 'kwh'],
            ['energy', 'Infinity', 'kwh'],
            ['count', 1.5, 'pcs'],
            ['count', 2147483648, 'pcs'],
        ]) {
            await rejected('INSERT INTO packaging_measurement (packaging_id, kind, value, unit) VALUES (40, $1, $2, $3)', [kind, value, unit]);
        }
        await rejected("INSERT INTO packaging_measurement (packaging_id, kind, value, unit) VALUES (20, 'coverage', 1, 'm2')");
        await rejected("INSERT INTO packaging_measurement (packaging_id, kind, value, unit) VALUES (1, 'volume', 1, 'l')");
        await rejected('INSERT INTO transfer_item (item_id, packaging_id) VALUES (2, 1)');
        await rejected('UPDATE product_packaging SET contained_packaging_id = 20, contained_count = 1 WHERE id = 1');
        expect(await runner.query('SELECT * FROM item_packaging ORDER BY id')).toEqual(legacyRows);
    });
});
