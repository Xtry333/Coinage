import { MigrationInterface, QueryRunner } from 'typeorm';

import { ITEMS_WITH_PACKAGING_V2 } from '../sql/items-with-packaging-v2';

export class AddVariablePackagingQuantity1796083201000 implements MigrationInterface {
    public async up(runner: QueryRunner): Promise<void> {
        await runner.query(`
            ALTER TABLE product_packaging ADD COLUMN quantity_unit VARCHAR(8);
            ALTER TABLE product_packaging ADD CONSTRAINT ck_product_packaging_quantity_unit CHECK (
                quantity_unit IS NULL OR (
                    quantity_unit IN ('g', 'kg', 'ml', 'cl', 'l', 'm3', 'm2', 'mm', 'cm', 'm', 'wh', 'kwh')
                    AND contained_packaging_id IS NULL
                )
            );
            ALTER TABLE transfer_item ALTER COLUMN unit_price TYPE NUMERIC(20,6);
            CREATE FUNCTION product_packaging_validate_quantity_unit() RETURNS TRIGGER LANGUAGE plpgsql AS $$
            BEGIN
                PERFORM 1 FROM item WHERE id = NEW.item_id FOR UPDATE;
                IF NEW.quantity_unit IS NOT NULL AND (
                    EXISTS (SELECT 1 FROM packaging_measurement WHERE packaging_id = NEW.id)
                    OR EXISTS (SELECT 1 FROM product_packaging WHERE contained_packaging_id = NEW.id)
                ) THEN
                    RAISE EXCEPTION 'Variable-quantity packaging cannot have fixed contents or be contained' USING ERRCODE = '23514';
                END IF;
                IF EXISTS (SELECT 1 FROM product_packaging WHERE id = NEW.contained_packaging_id AND quantity_unit IS NOT NULL) THEN
                    RAISE EXCEPTION 'Variable-quantity packaging cannot be contained' USING ERRCODE = '23514';
                END IF;
                IF TG_OP = 'UPDATE' THEN
                    IF NEW.quantity_unit IS DISTINCT FROM OLD.quantity_unit
                        AND EXISTS (SELECT 1 FROM transfer_item WHERE packaging_id = NEW.id) THEN
                        RAISE EXCEPTION 'Changing a purchased quantity unit requires a replacement package' USING ERRCODE = '23514';
                    END IF;
                END IF;
                RETURN NEW;
            END $$;
            CREATE TRIGGER trg_product_packaging_quantity_unit
                BEFORE INSERT OR UPDATE OF quantity_unit, contained_packaging_id, item_id ON product_packaging
                FOR EACH ROW EXECUTE FUNCTION product_packaging_validate_quantity_unit();
            CREATE FUNCTION packaging_measurement_require_fixed_quantity() RETURNS TRIGGER LANGUAGE plpgsql AS $$
            DECLARE product_id INT;
            BEGIN
                SELECT item_id INTO product_id FROM product_packaging WHERE id = NEW.packaging_id;
                PERFORM 1 FROM item WHERE id = product_id FOR UPDATE;
                IF EXISTS (SELECT 1 FROM product_packaging WHERE id = NEW.packaging_id AND quantity_unit IS NOT NULL) THEN
                    RAISE EXCEPTION 'Variable-quantity packaging cannot have fixed contents' USING ERRCODE = '23514';
                END IF;
                RETURN NEW;
            END $$;
            CREATE TRIGGER trg_packaging_measurement_fixed_quantity BEFORE INSERT OR UPDATE ON packaging_measurement
                FOR EACH ROW EXECUTE FUNCTION packaging_measurement_require_fixed_quantity();
            CREATE OR REPLACE VIEW items_with_packaging AS ${ITEMS_WITH_PACKAGING_V2};
        `);
    }

    public async down(): Promise<void> {
        throw new Error('Variable purchase units and precise rates cannot be downgraded losslessly. Restore a backup.');
    }
}
