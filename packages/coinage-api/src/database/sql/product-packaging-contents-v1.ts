/** Versioned SQL shared with the migration. Do not change after release; add a new version. */
export const PRODUCT_PACKAGING_CONTENTS_V1 = `
WITH RECURSIVE contents AS (
    SELECT p.id,
        COALESCE((
            SELECT JSONB_AGG(JSONB_BUILD_OBJECT('kind', m.kind, 'value', m.value, 'unit', m.unit) ORDER BY m.kind)
            FROM packaging_measurement m WHERE m.packaging_id = p.id
        ), '[]'::jsonb) AS measurements,
        (SELECT m.value FROM packaging_measurement m WHERE m.packaging_id = p.id AND m.kind = 'count') AS item_count,
        1 AS nesting_depth
    FROM product_packaging p WHERE p.contained_packaging_id IS NULL
    UNION ALL
    SELECT p.id,
        COALESCE((
            SELECT JSONB_AGG(JSONB_BUILD_OBJECT(
                'kind', m->>'kind', 'value', (m->>'value')::numeric * p.contained_count, 'unit', m->>'unit'
            ) ORDER BY m->>'kind')
            FROM JSONB_ARRAY_ELEMENTS(c.measurements) m
        ), '[]'::jsonb),
        COALESCE(c.item_count, 1) * p.contained_count,
        c.nesting_depth + 1
    FROM product_packaging p JOIN contents c ON c.id = p.contained_packaging_id
    WHERE c.nesting_depth < 32
)
SELECT c.id,
    (SELECT (m->>'value')::double precision FROM JSONB_ARRAY_ELEMENTS(c.measurements) m WHERE m->>'kind' = 'mass') AS weight,
    (SELECT m->>'unit' FROM JSONB_ARRAY_ELEMENTS(c.measurements) m WHERE m->>'kind' = 'mass') AS weight_unit,
    (SELECT (m->>'value')::double precision FROM JSONB_ARRAY_ELEMENTS(c.measurements) m WHERE m->>'kind' = 'volume') AS volume,
    (SELECT m->>'unit' FROM JSONB_ARRAY_ELEMENTS(c.measurements) m WHERE m->>'kind' = 'volume') AS volume_unit,
    c.item_count, c.nesting_depth, child.name AS contained_name, c.measurements
FROM contents c JOIN product_packaging p ON p.id = c.id
LEFT JOIN product_packaging child ON child.id = p.contained_packaging_id`;

export const ITEMS_WITH_MEASUREMENTS_V1 = `
SELECT item.id AS item_id, item.brand AS item_brand, item.name AS item_name,
    item.category_id AS item_category_id, item.container_size AS item_container_size,
    item.container_size_unit AS item_container_size_unit, item.created_date AS item_created_date,
    item.edited_date AS item_updated_date, c.id AS container_id, p.name AS container_name,
    contents.weight AS container_weight, contents.weight_unit AS container_weight_unit,
    contents.volume AS container_volume, contents.volume_unit AS container_volume_unit,
    contents.item_count AS container_item_count, p.id AS packaging_id, contents.measurements AS measurements
FROM product_packaging p JOIN item ON item.id = p.item_id
JOIN product_packaging_contents contents ON contents.id = p.id
LEFT JOIN container c ON c.id = p.container_id WHERE NOT p.is_archived`;
