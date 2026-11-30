/** Versioned SQL shared with the migration. Do not change after release; add a new version. */
export const ITEMS_WITH_MEASUREMENTS_V2 = `
SELECT item.id AS item_id, item.brand AS item_brand, item.name AS item_name,
    item.category_id AS item_category_id, item.created_date AS item_created_date,
    item.edited_date AS item_updated_date, p.container_id, p.name AS container_name,
    p.id AS packaging_id, contents.measurements
FROM product_packaging p JOIN item ON item.id = p.item_id
JOIN product_packaging_contents contents ON contents.id = p.id
WHERE NOT p.is_archived`;
