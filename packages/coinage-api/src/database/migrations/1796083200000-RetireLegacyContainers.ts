import { MigrationInterface, QueryRunner } from 'typeorm';

import { ITEMS_WITH_PACKAGING_V1 } from '../sql/items-with-packaging-v1';

export class RetireLegacyContainers1796083200000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            LOCK TABLE item, container, item_packaging, legacy_container_sizes, legacy_item_sizes,
                transfer_item, product_packaging, packaging_measurement IN ACCESS EXCLUSIVE MODE;
            DO $$
            BEGIN
                IF EXISTS (
                    SELECT 1 FROM transfer_item ti
                    LEFT JOIN product_packaging p ON p.id = ti.packaging_id AND p.item_id = ti.item_id
                    WHERE ti.container_id IS NOT NULL AND p.id IS NULL
                ) THEN
                    RAISE EXCEPTION 'Cannot retire containers: a legacy purchase has no valid product packaging';
                END IF;
                IF EXISTS (
                    SELECT 1 FROM item_packaging old
                    LEFT JOIN product_packaging p ON p.id = old.id AND p.item_id = old.item_id
                    WHERE p.id IS NULL
                ) THEN
                    RAISE EXCEPTION 'Cannot retire packaging snapshots: an original package has not been migrated';
                END IF;
            END $$;
        `);
        // Explicit RESTRICT drops: unexpected dependants must abort the entire migration.
        // No active package, measurement, purchase value, or package selection is rewritten.
        await queryRunner.query(`
            DROP VIEW items_with_containers;
            CREATE VIEW items_with_packaging AS ${ITEMS_WITH_PACKAGING_V1};
            DROP VIEW item_packaging_contents;
            ALTER TABLE transfer_item DROP COLUMN container_id;
            ALTER TABLE product_packaging DROP COLUMN container_id;
            DROP TABLE item_packaging;
            DROP FUNCTION item_packaging_prevent_cycles();
            DROP TABLE legacy_container_sizes;
            DROP TABLE legacy_item_sizes;
            DROP TABLE container;
            DO $$
            BEGIN
                IF TO_REGCLASS('typeorm_metadata') IS NOT NULL THEN
                    DELETE FROM typeorm_metadata WHERE type = 'VIEW'
                        AND name IN ('items_with_containers', 'item_packaging_contents')
                        AND (schema IS NULL OR schema = CURRENT_SCHEMA());
                END IF;
            END $$;
        `);
        // Pending AI reviews are persisted JSON, not relational FKs. Keep receipt
        // values/raw extraction intact while replacing their old suggestion shape.
        await queryRunner.query(`
            DO $$
            DECLARE
                stored RECORD;
                entry JSONB;
                candidate JSONB;
                suggested JSONB;
                available JSONB;
                upgraded JSONB;
                entries JSONB;
            BEGIN
                FOR stored IN
                    SELECT id, ai_extracted_data FROM receipt
                    WHERE JSONB_TYPEOF(ai_extracted_data #> '{normalized,items}') = 'array'
                    FOR UPDATE
                LOOP
                    entries := '[]'::jsonb;
                    FOR entry IN SELECT value FROM JSONB_ARRAY_ELEMENTS(stored.ai_extracted_data #> '{normalized,items}')
                    LOOP
                        IF entry ? 'suggestedContainer' OR entry ? 'historicalContainers' THEN
                            suggested := NULL;
                            available := '[]'::jsonb;
                            FOR candidate IN
                                SELECT value FROM JSONB_ARRAY_ELEMENTS(
                                    CASE WHEN JSONB_TYPEOF(entry->'historicalContainers') = 'array'
                                        THEN entry->'historicalContainers' ELSE '[]'::jsonb END
                                )
                            LOOP
                                SELECT JSONB_BUILD_OBJECT(
                                    'packagingId', p.id, 'name', p.name, 'measurements', contents.measurements,
                                    'lastUnitPrice', candidate->'lastUnitPrice'
                                ) INTO upgraded
                                FROM product_packaging p JOIN product_packaging_contents contents ON contents.id = p.id
                                WHERE p.id::text = candidate->>'packagingId' AND p.item_id::text = entry->>'itemId';
                                IF upgraded IS NOT NULL THEN available := available || JSONB_BUILD_ARRAY(upgraded); END IF;
                            END LOOP;
                            candidate := entry->'suggestedContainer';
                            SELECT JSONB_BUILD_OBJECT(
                                'packagingId', p.id, 'name', p.name, 'measurements', contents.measurements,
                                'lastUnitPrice', candidate->'lastUnitPrice'
                            ) INTO suggested
                            FROM product_packaging p JOIN product_packaging_contents contents ON contents.id = p.id
                            WHERE p.id::text = candidate->>'packagingId' AND p.item_id::text = entry->>'itemId';
                            entry := (entry - 'suggestedContainer' - 'historicalContainers'
                                - 'containerConfidence' - 'needsContainerConfirmation') || JSONB_BUILD_OBJECT(
                                    'suggestedPackaging', suggested,
                                    'availablePackaging', available,
                                    'packagingConfidence', CASE WHEN suggested IS NULL THEN '"none"'::jsonb
                                        ELSE COALESCE(entry->'containerConfidence', '"none"'::jsonb) END,
                                    'needsPackagingConfirmation',
                                        COALESCE(entry->'needsContainerConfirmation' = 'true'::jsonb, FALSE)
                                        OR (candidate IS NOT NULL AND candidate <> 'null'::jsonb AND suggested IS NULL)
                                );
                        END IF;
                        entries := entries || JSONB_BUILD_ARRAY(entry);
                    END LOOP;
                    UPDATE receipt SET ai_extracted_data = JSONB_SET(stored.ai_extracted_data, '{normalized,items}', entries)
                    WHERE id = stored.id;
                END LOOP;
            END $$;
        `);
    }

    public async down(): Promise<void> {
        throw new Error('Retired container snapshots cannot be reconstructed. Restore the pre-cleanup backup to roll back.');
    }
}
