import { MigrationInterface, QueryRunner } from 'typeorm';

import { ITEMS_WITH_MEASUREMENTS_V1, PRODUCT_PACKAGING_CONTENTS_V1 } from '../sql/product-packaging-contents-v1';

export class AddOptionalPackagingMeasurements1795900000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE product_packaging (
                id SERIAL PRIMARY KEY,
                item_id INT NOT NULL REFERENCES item(id) ON DELETE RESTRICT,
                name VARCHAR(64) NOT NULL DEFAULT 'Package',
                container_id INT REFERENCES container(id) ON DELETE RESTRICT,
                contained_packaging_id INT,
                contained_count INT,
                barcode VARCHAR(64),
                is_preferred BOOLEAN NOT NULL DEFAULT FALSE,
                is_archived BOOLEAN NOT NULL DEFAULT FALSE,
                CONSTRAINT uq_product_packaging_identity UNIQUE (id, item_id),
                CONSTRAINT ck_product_packaging_name CHECK (LENGTH(BTRIM(name)) > 0),
                CONSTRAINT ck_product_packaging_not_self CHECK (contained_packaging_id IS NULL OR contained_packaging_id <> id),
                CONSTRAINT ck_product_packaging_contained_count CHECK (
                    (contained_packaging_id IS NULL AND contained_count IS NULL) OR
                    (contained_packaging_id IS NOT NULL AND contained_count IS NOT NULL AND contained_count > 0)
                ),
                CONSTRAINT fk_product_packaging_contained_item FOREIGN KEY (contained_packaging_id, item_id)
                    REFERENCES product_packaging(id, item_id) ON DELETE RESTRICT
            );
            CREATE INDEX idx_product_packaging_item ON product_packaging(item_id);
            CREATE INDEX idx_product_packaging_contained ON product_packaging(contained_packaging_id);
            CREATE UNIQUE INDEX uq_product_packaging_preferred ON product_packaging(item_id) WHERE is_preferred AND NOT is_archived;
            CREATE TABLE packaging_measurement (
                packaging_id INT NOT NULL REFERENCES product_packaging(id) ON DELETE CASCADE,
                kind VARCHAR(16) NOT NULL,
                value NUMERIC NOT NULL,
                unit VARCHAR(8) NOT NULL,
                PRIMARY KEY (packaging_id, kind),
                CONSTRAINT ck_packaging_measurement_value CHECK (value > 0 AND value <= 1.7976931348623157e308::numeric),
                CONSTRAINT ck_packaging_measurement_count CHECK (kind <> 'count' OR (value = TRUNC(value) AND value <= 2147483647)),
                CONSTRAINT ck_packaging_measurement_unit CHECK (
                    (kind = 'mass' AND unit IN ('g', 'kg')) OR
                    (kind = 'volume' AND unit IN ('ml', 'cl', 'l', 'm3')) OR
                    (kind = 'count' AND unit = 'pcs') OR
                    (kind = 'coverage' AND unit = 'm2') OR
                    (kind = 'length' AND unit IN ('mm', 'cm', 'm')) OR
                    (kind = 'energy' AND unit IN ('wh', 'kwh'))
                )
            )
        `);
        // Copy every version, including archived ones, with stable IDs and exact containment links.
        await queryRunner.query(`
            LOCK TABLE item_packaging IN SHARE MODE;
            INSERT INTO product_packaging (
                id, item_id, name, container_id, contained_packaging_id, contained_count, barcode, is_preferred, is_archived
            )
            SELECT id, item_id, name, container_id, contained_packaging_id, contained_count, barcode, is_preferred, is_archived
            FROM item_packaging;
            SELECT SETVAL(PG_GET_SERIAL_SEQUENCE('product_packaging', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL)
            FROM product_packaging;
            INSERT INTO packaging_measurement (packaging_id, kind, value, unit)
            SELECT id, 'mass', weight::numeric, LOWER(BTRIM(weight_unit)) FROM item_packaging
                WHERE weight IS NOT NULL OR weight_unit IS NOT NULL
            UNION ALL
            SELECT id, 'volume', volume::numeric, LOWER(BTRIM(volume_unit)) FROM item_packaging
                WHERE volume IS NOT NULL OR volume_unit IS NOT NULL
            UNION ALL
            SELECT id, 'count', item_count::numeric, 'pcs' FROM item_packaging WHERE item_count IS NOT NULL
        `);
        await queryRunner.query(`
            ALTER TABLE transfer_item DROP CONSTRAINT fk_transfer_item_packaging_item;
            ALTER TABLE transfer_item ADD CONSTRAINT fk_transfer_item_packaging_item
                FOREIGN KEY (packaging_id, item_id) REFERENCES product_packaging(id, item_id) ON DELETE RESTRICT;
            COMMENT ON TABLE item_packaging IS
                'DEPRECATED: retained pre-measurement migration snapshot. Active packages are in product_packaging and packaging_measurement.';
            COMMENT ON TABLE product_packaging IS 'Versioned product-specific packaging identity and composition.';
            COMMENT ON TABLE packaging_measurement IS 'Optional additive net contents per leaf package; outer totals are derived.'
        `);
        await queryRunner.query(`
            CREATE FUNCTION product_packaging_prevent_cycles() RETURNS TRIGGER LANGUAGE plpgsql AS $$
            DECLARE
                invalid BOOLEAN;
                child_depth INT;
                parent_depth INT;
            BEGIN
                IF NEW.contained_packaging_id IS NULL THEN RETURN NEW; END IF;
                PERFORM 1 FROM item WHERE id = NEW.item_id FOR UPDATE;
                IF EXISTS (SELECT 1 FROM packaging_measurement WHERE packaging_id = NEW.id) THEN
                    RAISE EXCEPTION 'Outer-package measurements must be derived' USING ERRCODE = '23514';
                END IF;
                WITH RECURSIVE chain AS (
                    SELECT id, contained_packaging_id, ARRAY[id] AS path, 1 AS depth
                    FROM product_packaging WHERE id = NEW.contained_packaging_id AND item_id = NEW.item_id
                    UNION ALL
                    SELECT p.id, p.contained_packaging_id, c.path || p.id, c.depth + 1
                    FROM product_packaging p JOIN chain c ON p.id = c.contained_packaging_id
                    WHERE NOT (p.id = ANY(c.path)) AND c.depth < 32
                )
                SELECT COALESCE(BOOL_OR(id = NEW.id OR contained_packaging_id = ANY(path) OR depth >= 32), FALSE),
                    COALESCE(MAX(depth), 0) INTO invalid, child_depth FROM chain;
                IF TG_OP = 'UPDATE' THEN
                    WITH RECURSIVE parents AS (
                        SELECT id, 1 AS depth FROM product_packaging WHERE contained_packaging_id = NEW.id
                        UNION ALL
                        SELECT p.id, a.depth + 1 FROM product_packaging p
                        JOIN parents a ON p.contained_packaging_id = a.id WHERE a.depth < 32
                    )
                    SELECT COALESCE(MAX(depth), 0) INTO parent_depth FROM parents;
                    invalid := invalid OR child_depth + parent_depth >= 32;
                END IF;
                IF invalid THEN
                    RAISE EXCEPTION 'Packaging cannot form a cycle or exceed 32 nesting levels' USING ERRCODE = '23514';
                END IF;
                RETURN NEW;
            END $$;
            CREATE TRIGGER trg_product_packaging_prevent_cycles
                BEFORE INSERT OR UPDATE OF contained_packaging_id, contained_count, item_id ON product_packaging
                FOR EACH ROW EXECUTE FUNCTION product_packaging_prevent_cycles();
            CREATE FUNCTION packaging_measurement_require_leaf() RETURNS TRIGGER LANGUAGE plpgsql AS $$
            DECLARE product_id INT;
            BEGIN
                SELECT item_id INTO product_id FROM product_packaging WHERE id = NEW.packaging_id;
                PERFORM 1 FROM item WHERE id = product_id FOR UPDATE;
                IF EXISTS (SELECT 1 FROM product_packaging WHERE id = NEW.packaging_id AND contained_packaging_id IS NOT NULL) THEN
                    RAISE EXCEPTION 'Outer-package measurements must be derived' USING ERRCODE = '23514';
                END IF;
                RETURN NEW;
            END $$;
            CREATE TRIGGER trg_packaging_measurement_require_leaf BEFORE INSERT OR UPDATE ON packaging_measurement
                FOR EACH ROW EXECUTE FUNCTION packaging_measurement_require_leaf()
        `);
        await queryRunner.query(`CREATE VIEW product_packaging_contents AS ${PRODUCT_PACKAGING_CONTENTS_V1}`);
        await queryRunner.query(`DROP VIEW items_with_containers`);
        await queryRunner.query(`CREATE VIEW items_with_containers AS ${ITEMS_WITH_MEASUREMENTS_V1}`);
    }

    public async down(): Promise<void> {
        throw new Error('Optional measurements cannot be represented by the deprecated packaging table. Restore a backup to roll back.');
    }
}
