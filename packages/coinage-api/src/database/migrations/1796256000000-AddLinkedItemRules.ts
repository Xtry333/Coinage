import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLinkedItemRules1796256000000 implements MigrationInterface {
    public async up(runner: QueryRunner): Promise<void> {
        await runner.query(`
            CREATE TABLE item_link_rule (
                id SERIAL PRIMARY KEY,
                source_item_id INTEGER NOT NULL,
                source_packaging_id INTEGER,
                companion_item_id INTEGER NOT NULL,
                companion_packaging_id INTEGER,
                quantity_basis VARCHAR(5) NOT NULL,
                multiplier NUMERIC(20,6) NOT NULL,
                default_unit_price NUMERIC(20,6),
                currency_symbol VARCHAR(16),
                mode VARCHAR(7) NOT NULL,
                CONSTRAINT fk_item_link_rule_source_item FOREIGN KEY (source_item_id) REFERENCES item (id) ON DELETE RESTRICT,
                CONSTRAINT fk_item_link_rule_companion_item FOREIGN KEY (companion_item_id) REFERENCES item (id) ON DELETE RESTRICT,
                CONSTRAINT fk_item_link_rule_source_packaging FOREIGN KEY (source_packaging_id, source_item_id)
                    REFERENCES product_packaging (id, item_id) ON DELETE RESTRICT,
                CONSTRAINT fk_item_link_rule_companion_packaging FOREIGN KEY (companion_packaging_id, companion_item_id)
                    REFERENCES product_packaging (id, item_id) ON DELETE RESTRICT,
                CONSTRAINT fk_item_link_rule_currency FOREIGN KEY (currency_symbol) REFERENCES currency (symbol) ON DELETE RESTRICT,
                CONSTRAINT ck_item_link_rule_distinct_items CHECK (source_item_id <> companion_item_id),
                CONSTRAINT ck_item_link_rule_basis CHECK (quantity_basis IN ('unit', 'piece')),
                CONSTRAINT ck_item_link_rule_multiplier CHECK (multiplier > 0 AND multiplier <> 'NaN'),
                CONSTRAINT ck_item_link_rule_price CHECK (
                    (default_unit_price IS NULL AND currency_symbol IS NULL) OR
                    (default_unit_price IS NOT NULL AND default_unit_price >= 0 AND default_unit_price <> 'NaN' AND currency_symbol IS NOT NULL)
                ),
                CONSTRAINT ck_item_link_rule_mode CHECK (mode IN ('auto', 'suggest'))
            );
            CREATE UNIQUE INDEX uq_item_link_rule_item ON item_link_rule (source_item_id, companion_item_id) WHERE source_packaging_id IS NULL;
            CREATE UNIQUE INDEX uq_item_link_rule_packaging
                ON item_link_rule (source_item_id, source_packaging_id, companion_item_id) WHERE source_packaging_id IS NOT NULL;

            ALTER TABLE transfer_item
                ADD COLUMN parent_transfer_item_id INTEGER,
                ADD COLUMN linked_quantity_factor DOUBLE PRECISION,
                ADD CONSTRAINT uq_transfer_item_identity UNIQUE (id, transfer_id),
                ADD CONSTRAINT fk_transfer_item_parent FOREIGN KEY (parent_transfer_item_id, transfer_id) REFERENCES transfer_item (id, transfer_id),
                ADD CONSTRAINT ck_transfer_item_link CHECK (
                    (parent_transfer_item_id IS NULL AND linked_quantity_factor IS NULL) OR
                    (parent_transfer_item_id IS NOT NULL AND parent_transfer_item_id <> id AND unit_price >= 0 AND (
                        linked_quantity_factor IS NULL OR (linked_quantity_factor > 0 AND linked_quantity_factor < 'Infinity'::double precision)
                    ))
                );
            CREATE UNIQUE INDEX uq_transfer_item_companion ON transfer_item (parent_transfer_item_id, item_id) WHERE parent_transfer_item_id IS NOT NULL;
            ALTER TABLE receipt ADD COLUMN confirmed_transfer_ids INTEGER[];
        `);
    }

    public async down(runner: QueryRunner): Promise<void> {
        await runner.query(`
            ALTER TABLE receipt DROP COLUMN confirmed_transfer_ids;
            DROP INDEX uq_transfer_item_companion;
            ALTER TABLE transfer_item
                DROP CONSTRAINT fk_transfer_item_parent,
                DROP CONSTRAINT uq_transfer_item_identity,
                DROP CONSTRAINT ck_transfer_item_link,
                DROP COLUMN linked_quantity_factor,
                DROP COLUMN parent_transfer_item_id;
            DROP TABLE item_link_rule;
        `);
    }
}
