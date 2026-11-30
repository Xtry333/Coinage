import { QueryRunner } from 'typeorm';

import { AddOptionalPackagingMeasurements1795900000000 } from './1795900000000-AddOptionalPackagingMeasurements';

describe('optional packaging measurement migration', () => {
    it('copies stable identities and leaf measurements without rewriting the deprecated table or purchase values', async () => {
        const query = jest.fn().mockResolvedValue([]);
        await new AddOptionalPackagingMeasurements1795900000000().up({ query } as unknown as QueryRunner);
        const sql = query.mock.calls.map(([statement]) => statement).join('\n');
        expect(sql).toContain('CREATE TABLE product_packaging');
        expect(sql).toContain('CREATE TABLE packaging_measurement');
        expect(sql).toContain('FROM item_packaging');
        expect(sql).toContain('SELECT id, item_id, name, container_id, contained_packaging_id, contained_count, barcode, is_preferred, is_archived');
        expect(sql).toContain('REFERENCES product_packaging(id, item_id)');
        expect(sql).toContain('PG_GET_SERIAL_SEQUENCE');
        expect(sql).toContain('COMMENT ON TABLE item_packaging');
        expect(sql).toContain('product_packaging_contents');
        expect(sql).not.toMatch(/(?:UPDATE|DELETE FROM|DROP TABLE|ALTER TABLE)\s+item_packaging\b/i);
        expect(sql).not.toMatch(/UPDATE\s+transfer_item/i);
        expect(sql).toContain("kind = 'coverage' AND unit = 'm2'");
        expect(sql).toContain("kind = 'energy' AND unit IN ('wh', 'kwh')");
        expect(sql).toContain('Outer-package measurements must be derived');
    });

    it('does not pretend a lossy downgrade can restore the old schema', async () => {
        await expect(new AddOptionalPackagingMeasurements1795900000000().down()).rejects.toThrow('Restore a backup');
    });
});
