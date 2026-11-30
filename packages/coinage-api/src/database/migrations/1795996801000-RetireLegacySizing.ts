import { MigrationInterface, QueryRunner } from 'typeorm';

import { ITEMS_WITH_MEASUREMENTS_V2 } from '../sql/items-with-measurements-v2';

export class RetireLegacySizing1795996801000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            LOCK TABLE item, container, transfer_item, product_packaging, packaging_measurement IN SHARE ROW EXCLUSIVE MODE;
            CREATE TABLE legacy_container_sizes AS SELECT * FROM container;
            ALTER TABLE legacy_container_sizes ADD PRIMARY KEY (id);
            COMMENT ON TABLE legacy_container_sizes IS
                'DEPRECATED immutable pre-cleanup snapshot. Active product contents belong to packaging_measurement.';
            CREATE TABLE legacy_item_sizes AS SELECT id, container_size, container_size_unit FROM item;
            ALTER TABLE legacy_item_sizes ADD PRIMARY KEY (id);
            COMMENT ON TABLE legacy_item_sizes IS
                'DEPRECATED immutable pre-cleanup item sizes. Never used to infer purchase contents.';
            DO $$
            BEGIN
                IF EXISTS (
                    SELECT 1 FROM transfer_item ti WHERE ti.packaging_id IS NULL AND ti.container_id IS NOT NULL
                    AND NOT EXISTS (SELECT 1 FROM container c WHERE c.id = ti.container_id)
                ) THEN
                    RAISE EXCEPTION 'Cannot retire container sizing: a historical purchase references a missing container';
                END IF;
            END $$;
            CREATE TEMP TABLE coinage_container_backfill ON COMMIT DROP AS
            SELECT DISTINCT ti.item_id, c.id AS container_id, COALESCE(NULLIF(BTRIM(c.name), ''), 'Package') AS name,
                c.weight, c.weight_unit, c.volume, c.volume_unit, c.item_count, NULL::int AS packaging_id
            FROM transfer_item ti JOIN container c ON c.id = ti.container_id WHERE ti.packaging_id IS NULL;
            WITH copied AS (
                INSERT INTO product_packaging (item_id, container_id, name, is_archived)
                SELECT item_id, container_id, name, TRUE FROM coinage_container_backfill
                RETURNING id, item_id, container_id
            )
            UPDATE coinage_container_backfill b SET packaging_id = p.id FROM copied p
            WHERE p.item_id = b.item_id AND p.container_id = b.container_id;
            INSERT INTO packaging_measurement (packaging_id, kind, value, unit)
            SELECT packaging_id, 'mass', weight::numeric, LOWER(BTRIM(weight_unit)) FROM coinage_container_backfill
                WHERE weight IS NOT NULL OR weight_unit IS NOT NULL
            UNION ALL
            SELECT packaging_id, 'volume', volume::numeric, LOWER(BTRIM(volume_unit)) FROM coinage_container_backfill
                WHERE volume IS NOT NULL OR volume_unit IS NOT NULL
            UNION ALL
            SELECT packaging_id, 'count', item_count::numeric, 'pcs' FROM coinage_container_backfill WHERE item_count IS NOT NULL;
            UPDATE transfer_item ti SET packaging_id = b.packaging_id FROM coinage_container_backfill b
            WHERE ti.packaging_id IS NULL AND ti.item_id = b.item_id AND ti.container_id = b.container_id;
            ALTER TABLE container DROP COLUMN weight, DROP COLUMN weight_unit,
                DROP COLUMN volume, DROP COLUMN volume_unit, DROP COLUMN item_count;
            COMMENT ON TABLE container IS 'Shared format names only. Net contents are product-specific packaging_measurement rows.'
        `);
        await queryRunner.query('DROP VIEW items_with_containers');
        await queryRunner.query(`CREATE VIEW items_with_containers AS ${ITEMS_WITH_MEASUREMENTS_V2}`);
        await queryRunner.query('ALTER TABLE item DROP COLUMN container_size, DROP COLUMN container_size_unit');
    }

    public async down(): Promise<void> {
        throw new Error('Legacy sizing is retired. Restore a backup to roll back without losing measurement history.');
    }
}
