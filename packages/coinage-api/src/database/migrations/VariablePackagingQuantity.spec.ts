import { QueryRunner } from 'typeorm';

import { AddVariablePackagingQuantity1796083201000 } from './1796083201000-AddVariablePackagingQuantity';

describe('variable packaging quantity migration', () => {
    it('adds an optional basis without rewriting measurements, purchase quantities or existing package identities', async () => {
        const query = jest.fn().mockResolvedValue([]);
        await new AddVariablePackagingQuantity1796083201000().up({ query } as unknown as QueryRunner);
        const sql = query.mock.calls.map(([statement]) => statement).join('\n');
        expect(sql).toContain('ADD COLUMN quantity_unit VARCHAR(8)');
        expect(sql).toContain('ALTER COLUMN unit_price TYPE NUMERIC(20,6)');
        expect(sql).toContain('CREATE OR REPLACE VIEW items_with_packaging');
        expect(sql).toContain('packaging_measurement_require_fixed_quantity');
        expect(sql).toContain('Changing a purchased quantity unit requires a replacement');
        expect(sql).not.toMatch(/(?:UPDATE|DELETE FROM)\s+(?:product_packaging|packaging_measurement|transfer_item)\s/i);
    });
});
