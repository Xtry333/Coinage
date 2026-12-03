import { DataSource, QueryRunner } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';

import entities from '../../app/entities/_index';
import { getPostgresConnectionOptions } from '../../app/postgres-connection-options';
import { ItemPackagingService } from '../../app/services/item-packaging.service';
import { AddItemPackaging1795176000000 } from './1795176000000-AddItemPackaging';
import { AddPackagingComposition1795176001000 } from './1795176001000-AddPackagingComposition';
import { AddOptionalPackagingMeasurements1795900000000 } from './1795900000000-AddOptionalPackagingMeasurements';
import { RetireLegacySizing1795996801000 } from './1795996801000-RetireLegacySizing';
import { AddLinkedItemRules1796256000000 } from './1796256000000-AddLinkedItemRules';

const integration = process.env['COINAGE_PACKAGING_DB_TEST'] === '1' ? describe : describe.skip;

integration('legacy sizing cleanup on PostgreSQL', () => {
    let source: DataSource;
    let runner: QueryRunner;
    let legacyPackages: unknown[];
    let legacyContainers: unknown[];
    let legacyItems: unknown[];
    let packages: unknown[];
    let measurements: unknown[];
    let purchases: Array<{ id: number; packaging_id: number | null; [key: string]: unknown }>;
    let totals: unknown[];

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
        const schema = `coinage_sizing_cleanup_test_${process.pid}_${Date.now()}`;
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
            INSERT INTO item (id, name, container_size, container_size_unit) VALUES (1, 'Milk', 500, 'ml'), (2, 'Juice', NULL, NULL);
            INSERT INTO container (id, name, volume, volume_unit, item_count) VALUES (7, 'Bottle', 0.5, 'l', 1);
            INSERT INTO transfer (id, date) VALUES (1, '2026-11-01');
            INSERT INTO transfer_item (item_id, container_id, transfer_id, quantity, unit_price, total_set_price, total_set_discount)
                VALUES (1, 7, 1, 2, 3.50, 7, 1)
        `);
        await new AddItemPackaging1795176000000().up(runner);
        await new AddPackagingComposition1795176001000().up(runner);
        await runner.query(`
            UPDATE item_packaging SET is_archived = TRUE, is_preferred = FALSE WHERE container_id = 7;
            INSERT INTO item_packaging (id, item_id, name, contained_packaging_id, contained_count)
                VALUES (20, 1, 'Historical box', 1, 12), (30, 1, 'Historical pallet', 20, 10);
        `);
        await new AddOptionalPackagingMeasurements1795900000000().up(runner);
        await runner.query('ALTER TABLE product_packaging ADD COLUMN quantity_unit VARCHAR(8)');
        await new AddLinkedItemRules1796256000000().up(runner);
        // Simulate older clients still writing legacy data after the earlier migration.
        await runner.query(`
            UPDATE container SET name = 'Current bottle', volume = 750, volume_unit = ' ML ', item_count = NULL WHERE id = 7;
            INSERT INTO container (id, name) VALUES (8, 'Unmeasured format'), (9, 'Unused format');
            UPDATE container SET weight = -10, weight_unit = 'unknown' WHERE id = 9;
            UPDATE item SET container_size = 900, container_size_unit = 'ml' WHERE id = 1;
            INSERT INTO product_packaging (id, item_id, container_id, name) VALUES (40, 1, 7, 'Intentionally unknown');
            SELECT SETVAL(PG_GET_SERIAL_SEQUENCE('product_packaging', 'id'), 40);
            INSERT INTO transfer_item (item_id, container_id, packaging_id, transfer_id, quantity, unit_price, total_set_price, total_set_discount)
                VALUES
                    (1, NULL, 30, 1, 1, 420, 420, 20),
                    (1, 7, 40, 1, 1, 5, 5, 0),
                    (1, 7, NULL, 1, 2, 4, 8, 1),
                    (1, 7, NULL, 1, -1, 4, -4, 0),
                    (2, 7, NULL, 1, 3, 6, 18, 2),
                    (2, 8, NULL, 1, 1, 2, 2, 0),
                    (1, NULL, NULL, 1, 0.5, 10, 5, 0)
        `);
        legacyPackages = await runner.query('SELECT * FROM item_packaging ORDER BY id');
        legacyContainers = await runner.query('SELECT * FROM container ORDER BY id');
        legacyItems = await runner.query('SELECT id, container_size, container_size_unit FROM item ORDER BY id');
        packages = await runner.query('SELECT * FROM product_packaging ORDER BY id');
        measurements = await runner.query('SELECT * FROM packaging_measurement ORDER BY packaging_id, kind');
        purchases = await runner.query('SELECT * FROM transfer_item ORDER BY id');
        totals = await runner.query('SELECT * FROM product_packaging_contents ORDER BY id');
    });

    beforeEach(async () => {
        await runner.query('SAVEPOINT cleanup_test');
    });

    afterEach(async () => {
        await runner.query('ROLLBACK TO SAVEPOINT cleanup_test');
        await runner.query('RELEASE SAVEPOINT cleanup_test');
    });

    afterAll(async () => {
        if (runner?.isTransactionActive) await runner.rollbackTransaction();
        if (runner) await runner.release();
        if (source?.isInitialized) await source.destroy();
    });

    function isolatedSource(): DataSource {
        return {
            getRepository: runner.manager.getRepository.bind(runner.manager),
            transaction: runner.manager.transaction.bind(runner.manager),
        } as unknown as DataSource;
    }

    it('preserves every snapshot, known package version, measurement, containment total and purchase value', async () => {
        await new RetireLegacySizing1795996801000().up(runner);
        expect(await runner.query('SELECT * FROM item_packaging ORDER BY id')).toEqual(legacyPackages);
        expect(await runner.query('SELECT * FROM legacy_container_sizes ORDER BY id')).toEqual(legacyContainers);
        expect(await runner.query('SELECT * FROM legacy_item_sizes ORDER BY id')).toEqual(legacyItems);
        expect(await runner.query('SELECT * FROM product_packaging WHERE id <= 40 ORDER BY id')).toEqual(packages);
        expect(await runner.query('SELECT * FROM packaging_measurement WHERE packaging_id <= 40 ORDER BY packaging_id, kind')).toEqual(measurements);
        expect(await runner.query('SELECT * FROM product_packaging_contents WHERE id <= 40 ORDER BY id')).toEqual(totals);
        const after: typeof purchases = await runner.query('SELECT * FROM transfer_item ORDER BY id');
        expect(after.map((purchase) => ({ ...purchase, packaging_id: null }))).toEqual(purchases.map((purchase) => ({ ...purchase, packaging_id: null })));
        for (const purchase of purchases.filter((purchase) => purchase.packaging_id != null)) {
            expect(after.find((entry) => entry.id === purchase.id)?.packaging_id).toBe(purchase.packaging_id);
        }
        expect(after.find((purchase) => purchase.id === 8)?.packaging_id).toBeNull(); // Explicitly loose, despite legacy item size.
    });

    it('snapshots container-only purchases per product without merging into existing unknown packages', async () => {
        await new RetireLegacySizing1795996801000().up(runner);
        const copied = await runner.query('SELECT * FROM product_packaging WHERE id > 40 ORDER BY item_id, container_id');
        expect(copied).toHaveLength(3);
        expect(copied.every((entry: { is_archived: boolean; is_preferred: boolean }) => entry.is_archived && !entry.is_preferred)).toBe(true);
        expect(copied[0]).toMatchObject({ item_id: 1, container_id: 7, name: 'Current bottle' });
        const after: typeof purchases = await runner.query('SELECT * FROM transfer_item ORDER BY id');
        expect(after.find((purchase) => purchase.id === 4)?.packaging_id).toBe(copied[0].id);
        expect(after.find((purchase) => purchase.id === 5)?.packaging_id).toBe(copied[0].id);
        expect(after.find((purchase) => purchase.id === 6)?.packaging_id).toBe(copied[1].id);
        expect(after.find((purchase) => purchase.id === 7)?.packaging_id).toBe(copied[2].id);
        const api = new ItemPackagingService(isolatedSource());
        expect((await api.list(1)).find((entry) => entry.id === copied[0].id)).toMatchObject({
            isArchived: true,
            measurements: [{ kind: 'volume', value: 750, unit: 'ml' }],
        });
        expect((await api.list(1)).find((entry) => entry.id === 40)?.measurements).toEqual([]);
        expect((await api.list(2)).find((entry) => entry.id === copied[2].id)?.measurements).toEqual([]);
    });

    it('supports current TypeORM readers, name edits and measurement writes after dropping all active size columns', async () => {
        await new RetireLegacySizing1795996801000().up(runner);
        const columns: Array<{ table_name: string; column_name: string }> = await runner.query(`
            SELECT table_name, column_name FROM information_schema.columns
            WHERE table_schema = CURRENT_SCHEMA() AND table_name IN ('item', 'container', 'items_with_containers')
        `);
        for (const retired of ['weight', 'volume', 'item_count', 'container_size', 'container_size_unit', 'container_volume', 'item_container_size'])
            expect(columns.map((column) => column.column_name)).not.toContain(retired);
        expect(await runner.query('SELECT * FROM container WHERE id = 7')).toEqual([{ id: 7, name: 'Current bottle' }]);
        expect(
            (await runner.query('SELECT * FROM items_with_containers')).some(
                (entry: { packaging_id: number; measurements: unknown[] }) => entry.packaging_id === 40 && entry.measurements.length === 0,
            ),
        ).toBe(true);
        const isolated = isolatedSource();
        await runner.query("UPDATE container SET name = 'Renamed format' WHERE id = 7");
        const api = new ItemPackagingService(isolated);
        const created = await api.save(1, { name: 'Measured roll', measurements: [{ kind: 'length', value: 50, unit: 'm' }] });
        expect(created.id).toBeGreaterThan(40);
        expect((await api.list(1)).find((entry) => entry.id === created.id)?.measurements).toEqual([{ kind: 'length', value: 50, unit: 'm' }]);
        expect(await runner.query('SELECT * FROM legacy_container_sizes ORDER BY id')).toEqual(legacyContainers);
        expect(await runner.query('SELECT * FROM item_packaging ORDER BY id')).toEqual(legacyPackages);
    });

    it.each([
        "UPDATE container SET volume_unit = 'yards' WHERE id = 7",
        'UPDATE container SET volume = NULL WHERE id = 7',
        "UPDATE container SET weight = 0, weight_unit = 'g' WHERE id = 7",
        'UPDATE container SET item_count = -1 WHERE id = 7',
        "UPDATE container SET volume = 'NaN' WHERE id = 7",
        "UPDATE container SET volume = 'Infinity' WHERE id = 7",
        'UPDATE transfer_item SET container_id = 999 WHERE id = 4',
    ])('fails atomically rather than discarding invalid referenced legacy contents: %s', async (invalid) => {
        await runner.query(invalid);
        await runner.query('SAVEPOINT invalid_legacy_size');
        await expect(new RetireLegacySizing1795996801000().up(runner)).rejects.toThrow();
        await runner.query('ROLLBACK TO SAVEPOINT invalid_legacy_size');
        await runner.query('RELEASE SAVEPOINT invalid_legacy_size');
        expect(await runner.query("SELECT TO_REGCLASS('legacy_container_sizes') AS snapshot")).toEqual([{ snapshot: null }]);
        expect(await runner.query('SELECT * FROM item_packaging ORDER BY id')).toEqual(legacyPackages);
        expect(await runner.query('SELECT * FROM product_packaging ORDER BY id')).toEqual(packages);
        expect(await runner.query('SELECT * FROM packaging_measurement ORDER BY packaging_id, kind')).toEqual(measurements);
        expect(
            await runner.query(
                "SELECT column_name FROM information_schema.columns WHERE table_schema = CURRENT_SCHEMA() AND table_name = 'item' AND column_name = 'container_size'",
            ),
        ).toEqual([{ column_name: 'container_size' }]);
    });
});
